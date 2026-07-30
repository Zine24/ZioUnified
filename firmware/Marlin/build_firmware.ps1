param([switch]$FullRebuild = $false)

$ProjectRoot = "C:\Users\zinem\Documents\New project\ZioUnified\firmware\Marlin"
$BuildDir = "$ProjectRoot\.pio\build\mks_tinybee"
$Toolchain = "C:\Users\zinem\.platformio\packages\toolchain-xtensa32\bin"
$Framework = "C:\Users\zinem\.platformio\packages\framework-arduinoespressif32@3.10006.210326"
$Python = "C:\Users\zinem\.platformio\penv\Scripts\python.exe"
$Esptool = "$Python C:\Users\zinem\.platformio\packages\tool-esptoolpy\esptool.py"
$ar = "$Toolchain\xtensa-esp32-elf-ar.exe"
$gcc = "$Toolchain\xtensa-esp32-elf-g++.exe"

# -------------------------------------------------------------------
# Helper: quote a path for GCC response files
# -------------------------------------------------------------------
function qp([string]$p) { return '"' + $p.Replace('\', '/') + '"' }

# -------------------------------------------------------------------
# Step 1: PlatformIO compilation
# -------------------------------------------------------------------
Write-Host "=== Step 1: PlatformIO Compilation ===" -ForegroundColor Cyan
Push-Location $ProjectRoot
$pioOutput = if ($FullRebuild) {
    & platformio run --environment mks_tinybee 2>&1
} else {
    & platformio run --environment mks_tinybee 2>&1
}
Pop-Location
$pioOutput | Out-String | Write-Host
$pioOutput | Out-File -FilePath "$BuildDir\build_log.txt"

if ($LASTEXITCODE -eq 0 -and (Test-Path "$BuildDir\firmware.elf")) {
    Write-Host "PlatformIO linking succeeded!" -ForegroundColor Green
    exit 0
}
Write-Host "PlatformIO linking failed (expected on Windows). Proceeding manually..." -ForegroundColor Yellow

# -------------------------------------------------------------------
# Step 2: Collect all .o files
# -------------------------------------------------------------------
Write-Host "=== Step 2: Collecting object files ===" -ForegroundColor Cyan
$oFiles = @(Get-ChildItem -Path "$BuildDir\src" -Recurse -Filter "*.o" | % { $_.FullName })
$rootOs = @(Get-ChildItem -Path "$BuildDir" -Filter "Marlin*.o" | % { $_.FullName })
$oFiles += $rootOs

Write-Host "Found $($oFiles.Count) .o files to archive"

# -------------------------------------------------------------------
# Step 3: Create static archive
# -------------------------------------------------------------------
Write-Host "=== Step 3: Creating object archive ===" -ForegroundColor Cyan
$archiveRsp = "$env:TEMP\marlin_archive.rsp"
$oFiles | % { qp $_ } | Set-Content -Path $archiveRsp -Encoding ASCII
$archive = "$BuildDir\marlin_all.a"
if (Test-Path $archive) { Remove-Item $archive -Force }
Write-Host "Archiving $($oFiles.Count) files..." -ForegroundColor Yellow
& $ar rcs $archive ('@' + $archiveRsp) 2>&1
if ($LASTEXITCODE -ne 0) { throw "ar archive creation failed" }
Write-Host "Archive: $((Get-Item $archive).Length / 1KB) KB" -ForegroundColor Green

# -------------------------------------------------------------------
# Step 4: Collect library .a archives and linker scripts
# -------------------------------------------------------------------
Write-Host "=== Step 4: Building linker command ===" -ForegroundColor Cyan
$libArchives = @(Get-ChildItem -Path "$BuildDir" -Recurse -Filter "*.a" | % { $_.FullName } | Sort-Object)

# ESP-IDF SDK libraries
$sdkLibDirs = @($BuildDir, "$Framework\tools\sdk\lib", "$Framework\tools\sdk\ld")
$linkerScripts = @(
    "esp32_out.ld", "esp32.project.ld", "esp32.rom.ld",
    "esp32.peripherals.ld", "esp32.rom.libgcc.ld", "esp32.rom.spiram_incompatible_fns.ld"
)

$espLibs = @(
    "gcc","esp_websocket_client","wpa2","detection","esp_https_server","wps","hal","console",
    "pe","soc","sdmmc","pthread","log","esp_http_client","json","mesh","esp32-camera",
    "net80211","wpa_supplicant","c","mqtt","cxx","esp_https_ota","ulp","efuse","pp",
    "mdns","bt","wpa","spiffs","heap","image_util","unity","rtc","mbedtls",
    "face_recognition","nghttp","jsmn","openssl","core","fatfs","m","protocomm",
    "smartconfig","xtensa-debug-module","dl","esp_event","esp-tls","fd","espcoredump",
    "esp_http_server","fr","smartconfig_ack","wear_levelling","tcp_transport","lwip",
    "phy","vfs","coap","esp32","libsodium","bootloader_support","driver","coexist",
    "asio","od","micro-ecc","esp_ringbuf","detection_cat_face","app_update","espnow",
    "face_detection","app_trace","newlib","btdm_app","wifi_provisioning","freertos",
    "freemodbus","ethernet","nvs_flash","spi_flash","c_nano","expat","fb_gfx",
    "protobuf-c","esp_adc_cal","tcpip_adapter","stdc++"
)

# Build response file content
$linkContent = New-Object System.Collections.Generic.List[string]
$linkContent.Add("-o " + (qp "$BuildDir\firmware.elf"))
foreach ($script in $linkerScripts) {
    $linkContent.Add("-T " + (qp "$Framework\tools\sdk\ld\$script"))
}
$linkContent.Add("-nostdlib")
$linkContent.Add("-Wl,-static")
$linkContent.Add("-u call_user_start_cpu0")
$linkContent.Add("-Wl,--undefined=uxTopUsedPriority")
$linkContent.Add("-Wl,--gc-sections")
$linkContent.Add("-Wl,-EL")
$linkContent.Add("-u ld_include_panic_highint_hdl")
$linkContent.Add("-u __cxa_guard_dummy")
$linkContent.Add("-u __cxx_fatal_exception")

# Our archive (replaces 818+ individual .o files)
$linkContent.Add("-Wl,--whole-archive")
$linkContent.Add((qp $archive))
$linkContent.Add("-Wl,--no-whole-archive")

# Library search paths
foreach ($dir in $sdkLibDirs) {
    $linkContent.Add("-L " + (qp $dir))
}

# Linker group with all library archives and -l flags
$linkContent.Add("-Wl,--start-group")
foreach ($lib in $libArchives) {
    $linkContent.Add((qp $lib))
}
foreach ($l in $espLibs) {
    $linkContent.Add("-l$l")
}
$linkContent.Add("-Wl,--end-group")

# Write response file (using TEMP dir - no spaces in path)
$linkRsp = "$env:TEMP\marlin_link.rsp"
$linkContent | Set-Content -Path $linkRsp -Encoding ASCII
Write-Host "Link response file: $((Get-Item $linkRsp).Length / 1KB) KB" -ForegroundColor Yellow

# -------------------------------------------------------------------
# Step 5: Run linker via g++ with @response_file
# -------------------------------------------------------------------
Write-Host "=== Step 5: Linking firmware.elf ===" -ForegroundColor Cyan
Write-Host "Running: xtensa-esp32-elf-g++ @marlin_link.rsp" -ForegroundColor Yellow
$output = & $gcc ('@' + $linkRsp) 2>&1
$exit = $LASTEXITCODE

if ($output) { $output | Out-String | Write-Host }
if ($exit -ne 0) { throw "Linking failed (exit code $exit)" }
if (-not (Test-Path "$BuildDir\firmware.elf")) { throw "firmware.elf not created" }

Write-Host "firmware.elf: $((Get-Item "$BuildDir\firmware.elf").Length / 1KB) KB" -ForegroundColor Green

# -------------------------------------------------------------------
# Step 6: Generate firmware.bin
# -------------------------------------------------------------------
Write-Host "=== Step 6: Generating firmware.bin ===" -ForegroundColor Cyan
Write-Host "Running esptool.py elf2image..." -ForegroundColor Yellow
$binOutput = & $Python C:\Users\zinem\.platformio\packages\tool-esptoolpy\esptool.py `
    --chip esp32 elf2image --flash_mode qio --flash_size 4MB --flash_freq 80m `
    -o "$BuildDir\firmware.bin" "$BuildDir\firmware.elf" 2>&1
$binExit = $LASTEXITCODE
if ($binExit -ne 0) {
    Write-Host "esptool warning (exit code $binExit): $binOutput" -ForegroundColor Yellow
} else {
    Write-Host "firmware.bin: $((Get-Item "$BuildDir\firmware.bin").Length / 1KB) KB" -ForegroundColor Green
}

Write-Host "=== BUILD COMPLETE ===" -ForegroundColor Green
Write-Host "  firmware.elf: $BuildDir\firmware.elf" -ForegroundColor White
if (Test-Path "$BuildDir\firmware.bin") {
    Write-Host "  firmware.bin: $BuildDir\firmware.bin" -ForegroundColor White
}
