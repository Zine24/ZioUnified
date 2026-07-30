#include "zicam.h"

#include <WebServer.h>
#include <SD_MMC.h>
#include <WiFi.h>

static WebServer server(80);

static const char* kIndexHtml =
    "<!doctype html><html><head><meta charset='utf-8'/>"
    "<meta name='viewport' content='width=device-width,initial-scale=1'/>"
    "<title>ZiCam</title>"
    "<style>"
    "body{font-family:system-ui,Segoe UI,Roboto,Arial;background:#050010;color:#f2f2ff;margin:0;padding:16px}"
    ".card{border:1px solid rgba(255,0,153,.25);border-radius:14px;padding:14px;background:rgba(0,0,0,.25);max-width:980px;margin:0 auto}"
    "button{padding:10px 12px;border-radius:12px;border:1px solid rgba(0,255,240,.35);background:transparent;color:#f2f2ff;margin-right:8px}"
    "pre{white-space:pre-wrap} a{color:#00fff0}"
    "</style></head><body>"
    "<div class='card'>"
    "<h1 style='margin:0 0 8px 0'>ZiCam</h1>"
    "<div style='color:#9aa;margin-bottom:10px'>Stream + microSD recorder</div>"
    "<img id='s' style='width:100%;height:auto;border-radius:12px;border:1px solid rgba(0,255,240,.25)'/>"
    "<div style='margin-top:12px'>"
    "<button onclick='fetch(\"/rec/start\").then(()=>tick())'>REC START</button>"
    "<button onclick='fetch(\"/rec/stop\").then(()=>tick())'>REC STOP</button>"
    "<button onclick='window.open(\"/rec/download\",\"_blank\")'>DOWNLOAD</button>"
    "<button onclick='fetch(\"/rec/list\").then(r=>r.text()).then(t=>{document.getElementById(\"st\").textContent=t;})'>LIST</button>"
    "<button onclick='tick()'>STATUS</button>"
    "</div>"
    "<pre id='st' style='margin-top:10px'>Loading...</pre>"
    "<div style='margin-top:8px;color:#9aa'>Stream URL: <a id='u'></a></div>"
    "</div>"
    "<script>"
    "const host=location.hostname;"
    "const url='http://'+host+'/stream';"
    "document.getElementById('s').src=url;"
    "const a=document.getElementById('u');a.href=url;a.textContent=url;"
    "async function tick(){const r=await fetch('/rec/status',{cache:'no-store'});"
    "document.getElementById('st').textContent=await r.text();}"
    "setInterval(tick,1000);tick();"
    "</script></body></html>";

static const char* kDeskHtml = R"HTML(
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8"/>
  <meta name="viewport" content="width=device-width, initial-scale=1"/>
  <title>ZIOCONTROL Desk</title>
  <style>
    :root{
      --bg0:#050010;--bg1:#120025;--panel:rgba(0,0,0,.28);
      --border:rgba(255,0,153,.25);--neon:#ff0099;--cyan:#00fff0;
      --text:#f2f2ff;--muted:#9aa0b6;
    }
    *{box-sizing:border-box} html,body{height:100%}
    body{margin:0;font-family:system-ui,Segoe UI,Roboto,Arial;color:var(--text);
      background:radial-gradient(1200px 500px at 20% -10%, rgba(255,0,153,.20), transparent 55%),
              radial-gradient(900px 600px at 80% 0%, rgba(0,255,240,.16), transparent 60%),
              linear-gradient(180deg,var(--bg0),var(--bg1));}
    .mono{font-family:ui-monospace,Menlo,Consolas,monospace}
    header{display:flex;align-items:center;justify-content:space-between;gap:14px;padding:12px 14px;border-bottom:1px solid var(--border);background:rgba(0,0,0,.20);backdrop-filter: blur(8px);}
    .brand{font-weight:900;letter-spacing:.3px}
    .sub{color:var(--muted);font-size:12px;margin-top:2px}
    .layout{display:grid;grid-template-columns:260px 1fr 320px;gap:12px;padding:12px;height:calc(100% - 58px);}
    @media (max-width: 1100px){.layout{grid-template-columns:1fr;height:auto}}
    .col{display:flex;flex-direction:column;gap:12px;min-height:0}
    .panel{border:1px solid var(--border);border-radius:16px;background:var(--panel);padding:12px;box-shadow:0 0 0 1px rgba(0,255,240,.04) inset;}
    .title{font-weight:900;margin-bottom:8px}
    .hint{color:var(--muted);font-size:12px;margin-bottom:8px}
    .btn{cursor:pointer;border:1px solid rgba(0,255,240,.25);color:var(--text);
      background:linear-gradient(180deg, rgba(0,0,0,.20), rgba(0,0,0,.30));
      padding:10px 12px;border-radius:12px;}
    .btn:hover{border-color:var(--cyan);box-shadow:0 0 18px rgba(0,255,240,.10)}
    .btn:disabled{opacity:.45;cursor:not-allowed}
    .btnFull{width:100%;text-align:left}
    .frame{border-radius:14px;overflow:hidden;border:1px solid rgba(0,255,240,.22);background:#000;height:min(62vh,620px);display:flex;align-items:center;justify-content:center}
    .frame img{width:100%;height:100%;object-fit:contain}
    .row{display:flex;gap:10px;flex-wrap:wrap}
    .field{display:flex;flex-direction:column;gap:6px;margin-top:10px}
    label{color:var(--muted);font-size:12px}
    input,select{background:rgba(0,0,0,.25);border:1px solid rgba(255,0,153,.25);color:var(--text);padding:10px 12px;border-radius:12px;outline:none}
    input:focus,select:focus{border-color:var(--neon)}
    .epForm{display:grid;grid-template-columns:1fr 1fr auto;gap:8px;align-items:center}
    .epList{display:flex;flex-direction:column;gap:8px;margin-top:10px}
    .epItem{display:flex;gap:8px;align-items:center;justify-content:space-between;border:1px solid rgba(255,0,153,.20);border-radius:12px;padding:10px;background:rgba(0,0,0,.18)}
    .epName{font-weight:900;color:var(--cyan);font-size:12px}
    .epUrl{color:var(--muted);font-size:12px;word-break:break-all}
    .mini{padding:8px 10px;border-radius:10px;font-size:12px}
    pre{margin:0;white-space:pre-wrap;word-break:break-word}
    .hidden{display:none}
  </style>
</head>
<body>
  <header>
    <div>
      <div class="brand">ZIOCONTROL Desk</div>
      <div class="sub">Hosted on ESP32 • stream + recorder + endpoints</div>
    </div>
    <div class="mono" id="host">host</div>
  </header>

  <div class="layout">
    <aside class="col">
      <div class="panel">
        <div class="title">Buttons</div>
        <button class="btn btnFull" data-view="camera">Camera</button>
        <button class="btn btnFull" data-view="rec">Recorder</button>
        <button class="btn btnFull" data-view="endpoints">Endpoints</button>
      </div>
      <div class="panel">
        <div class="title">Available</div>
        <div class="hint">Printer RX/TX endpoints: will be added in your Marlin/RAMPS bridge.</div>
      </div>
    </aside>

    <main class="col">
      <section class="panel" id="view-camera">
        <div class="title">Embedded Camera Stream</div>
        <div class="hint">MJPEG: <span class="mono" id="streamUrl"></span></div>
        <div class="frame"><img id="stream" alt="stream"/></div>
      </section>

      <section class="panel hidden" id="view-rec">
        <div class="title">Recorder Controls</div>
        <div class="row" style="margin:10px 0">
          <button class="btn" id="recStart">REC START</button>
          <button class="btn" id="recStop">REC STOP</button>
          <button class="btn" id="recDownload">DOWNLOAD</button>
          <button class="btn" id="recList">LIST</button>
          <button class="btn" id="recStatus">STATUS</button>
        </div>
        <pre class="mono" id="recOut">Loading...</pre>
      </section>

      <section class="panel hidden" id="view-endpoints">
        <div class="title">Custom Endpoints</div>
        <div class="hint">Saved in your browser (localStorage).</div>
        <div class="epForm">
          <input id="epName" placeholder="Name (e.g. REC START)"/>
          <input id="epPath" placeholder="Path (e.g. /rec/start)"/>
          <button class="btn" id="epAdd">Add</button>
        </div>
        <div id="epList" class="epList"></div>
      </section>
    </main>

    <aside class="col">
      <div class="panel">
        <div class="title">Quick Links</div>
        <div class="hint mono" id="links"></div>
      </div>
      <div class="panel">
        <div class="title">Notes</div>
        <div class="hint">If you want full desktop UI, keep using your PC version; this is the hosted slim version.</div>
      </div>
    </aside>
  </div>

  <script>
    const $ = (s) => document.querySelector(s);
    const host = location.hostname;
    const base = 'http://' + host;
    const streamUrl = base + '/stream';
    $('#host').textContent = host;
    $('#streamUrl').textContent = streamUrl;
    $('#stream').src = streamUrl;
    $('#links').textContent =
      'Panel: ' + base + '/\\n' +
      'Desk: ' + base + '/desk\\n' +
      'Stream: ' + streamUrl + '\\n' +
      'REC: ' + base + '/rec/start | /rec/stop | /rec/status | /rec/list | /rec/download';

    function show(view){
      ['camera','rec','endpoints'].forEach(v => {
        $('#view-'+v).classList.toggle('hidden', v !== view);
      });
    }
    document.querySelectorAll('[data-view]').forEach(b => b.addEventListener('click', () => show(b.dataset.view)));

    async function recTick(){
      try{
        const r = await fetch('/rec/status', {cache:'no-store'});
        $('#recOut').textContent = await r.text();
      }catch(e){
        $('#recOut').textContent = 'REC status failed';
      }
    }
    $('#recStart').addEventListener('click', async()=>{await fetch('/rec/start'); recTick();});
    $('#recStop').addEventListener('click', async()=>{await fetch('/rec/stop'); recTick();});
    $('#recDownload').addEventListener('click', ()=>window.open('/rec/download','_blank','noopener'));
    $('#recList').addEventListener('click', async()=>{
      const r = await fetch('/rec/list', {cache:'no-store'});
      $('#recOut').textContent = await r.text();
    });
    $('#recStatus').addEventListener('click', recTick);
    setInterval(recTick, 1000);
    recTick();

    function escapeHtml(s){
      return String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
        .replaceAll('\"','&quot;').replaceAll(\"'\",'&#039;');
    }
    function loadEndpoints(){
      try{
        const raw = localStorage.getItem('zio_endpoints');
        if(!raw) return [
          {name:'REC START', path:'/rec/start'},
          {name:'REC STOP', path:'/rec/stop'},
          {name:'REC STATUS', path:'/rec/status'},
          {name:'REC LIST', path:'/rec/list'},
        ];
        const p = JSON.parse(raw);
        if(!Array.isArray(p)) return [];
        return p.filter(x => x && typeof x.name==='string' && typeof x.path==='string');
      }catch{ return []; }
    }
    function saveEndpoints(list){ localStorage.setItem('zio_endpoints', JSON.stringify(list)); }
    let endpoints = loadEndpoints();

    function renderEndpoints(){
      const root = $('#epList');
      root.innerHTML = '';
      endpoints.forEach((ep, idx) => {
        const url = base + (ep.path.startsWith('/') ? ep.path : ('/' + ep.path));
        const item = document.createElement('div');
        item.className='epItem';
        item.innerHTML =
          '<div style=\"min-width:0\">' +
          '  <div class=\"epName\">' + escapeHtml(ep.name) + '</div>' +
          '  <div class=\"epUrl mono\">' + escapeHtml(url) + '</div>' +
          '</div>' +
          '<div class=\"row\">' +
          '  <button class=\"btn mini\" data-open=\"'+idx+'\">Open</button>' +
          '  <button class=\"btn mini\" data-run=\"'+idx+'\">Run</button>' +
          '  <button class=\"btn mini\" data-del=\"'+idx+'\">Del</button>' +
          '</div>';
        root.appendChild(item);
      });
      root.querySelectorAll('[data-open]').forEach(b => b.addEventListener('click', () => {
        const i = Number(b.getAttribute('data-open'));
        const ep = endpoints[i];
        window.open(base + ep.path, '_blank', 'noopener');
      }));
      root.querySelectorAll('[data-run]').forEach(b => b.addEventListener('click', async() => {
        const i = Number(b.getAttribute('data-run'));
        const ep = endpoints[i];
        try{
          const r = await fetch(ep.path, {cache:'no-store'});
          $('#recOut').textContent = 'Endpoint ' + ep.name + ' -> ' + r.status + '\\n' + (await r.text());
          show('rec');
        }catch(e){
          $('#recOut').textContent = 'Endpoint ' + ep.name + ' failed';
          show('rec');
        }
      }));
      root.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', () => {
        const i = Number(b.getAttribute('data-del'));
        endpoints.splice(i, 1);
        saveEndpoints(endpoints);
        renderEndpoints();
      }));
    }
    $('#epAdd').addEventListener('click', () => {
      const name = ($('#epName').value || '').trim();
      const path = ($('#epPath').value || '').trim();
      if(!name || !path) return;
      const fixed = path.startsWith('/') ? path : ('/' + path);
      endpoints.unshift({name, path: fixed});
      saveEndpoints(endpoints);
      $('#epName').value=''; $('#epPath').value='';
      renderEndpoints();
    });
    renderEndpoints();
    show('camera');
  </script>
</body>
</html>
)HTML";

static void handleIndex() {
  server.send(200, "text/html", kIndexHtml);
}

static void handleDesk() {
  server.send(200, "text/html", kDeskHtml);
}

static void handleRecStart() {
  startRecording();
  server.send(200, "text/plain", "REC ON");
}

static void handleRecStop() {
  stopRecording();
  server.send(200, "text/plain", "REC OFF");
}

static void handleRecStatus() {
  server.send(200, "application/json", recorderStatusJson());
}

static void handleRecDownload() {
  // Descarga el último archivo generado si existe.
  // recorderStatusJson() incluye path; aquí usamos función helper dentro de recorder.cpp.
  const String path = recorderLastVideoPath();
  if (!path.length() || !SD_MMC.exists(path.c_str())) {
    server.send(404, "text/plain", "No video available");
    return;
  }
  File f = SD_MMC.open(path.c_str(), FILE_READ);
  if (!f) {
    server.send(500, "text/plain", "Open failed");
    return;
  }
  server.streamFile(f, "video/x-motion-jpeg");
  f.close();
}

static void handleRecList() {
  if (!SD_MMC.exists("/REC")) {
    server.send(200, "application/json", "{\"ok\":true,\"sessions\":[]}");
    return;
  }

  File recDir = SD_MMC.open("/REC");
  if (!recDir || !recDir.isDirectory()) {
    server.send(500, "application/json", "{\"ok\":false,\"error\":\"/REC open failed\"}");
    return;
  }

  String out;
  out.reserve(4096);
  out += "{\"ok\":true,\"sessions\":[";

  bool firstSession = true;
  for (File s = recDir.openNextFile(); s; s = recDir.openNextFile()) {
    if (!s.isDirectory()) {
      s.close();
      continue;
    }

    String sessionName = String(s.name());
    // Build /REC/<session>
    String sessionPath = String("/REC/") + sessionName;

    File sessionDir = SD_MMC.open(sessionPath.c_str());
    if (!sessionDir || !sessionDir.isDirectory()) {
      s.close();
      continue;
    }

    if (!firstSession) out += ",";
    firstSession = false;

    out += "{\"name\":\"";
    out += sessionName;
    out += "\",\"files\":[";

    bool firstFile = true;
    for (File f = sessionDir.openNextFile(); f; f = sessionDir.openNextFile()) {
      if (f.isDirectory()) {
        f.close();
        continue;
      }
      if (!firstFile) out += ",";
      firstFile = false;

      out += "{\"name\":\"";
      out += String(f.name());
      out += "\",\"size\":";
      out += String((unsigned long)f.size());
      out += "}";
      f.close();

      // Prevent huge response if many files
      if (out.length() > 20000) break;
    }
    out += "]}";

    sessionDir.close();
    s.close();

    if (out.length() > 22000) break;
  }

  out += "]}";
  recDir.close();

  server.send(200, "application/json", out);
}

static void handleFeederStatus() { server.send(200, "application/json", feederStatusJson()); }

// ===================== MJPEG STREAM (vía WebServer :80) =====================
static void handleStream() {
  WiFiClient client = server.client();
  client.print(
    "HTTP/1.1 200 OK\r\n"
    "Content-Type: multipart/x-mixed-replace; boundary=frame\r\n"
    "Cache-Control: no-cache\r\n"
    "Connection: close\r\n\r\n"
  );
  while (client.connected()) {
    camera_fb_t *fb = esp_camera_fb_get();
    if (!fb) { delay(10); continue; }
    client.print("--frame\r\nContent-Type: image/jpeg\r\nContent-Length: ");
    client.print(fb->len);
    client.print("\r\n\r\n");
    client.write(fb->buf, fb->len);
    client.print("\r\n");
    esp_camera_fb_return(fb);
    delay(100);
  }
}

static void handleFeederMove() {
  if (!server.hasArg("n")) { server.send(400, "text/plain", "missing n"); return; }
  uint8_t n = server.arg("n").toInt();
  int32_t r = server.hasArg("r") ? server.arg("r").toInt() : 0;
  int32_t a = server.hasArg("a") ? server.arg("a").toInt() : 0;
  if (feederMove(n, r, a)) server.send(200, "application/json", "{\"ok\":true}");
  else server.send(200, "application/json", "{\"ok\":false,\"error\":\"busy or bad feeder\"}");
}

static void handleFeederSwap() {
  if (!server.hasArg("n")) { server.send(400, "text/plain", "missing n"); return; }
  uint8_t n = server.arg("n").toInt();
  if (feederSwap(n)) server.send(200, "application/json", "{\"ok\":true}");
  else server.send(200, "application/json", "{\"ok\":false,\"error\":\"busy or bad feeder\"}");
}

static void handleFeederAbort() { feederAbort(); server.send(200, "application/json", "{\"ok\":true}"); }

void initServer() {
  server.on("/", HTTP_GET, handleIndex);
  server.on("/stream", HTTP_GET, handleStream);
  server.on("/desk", HTTP_GET, handleDesk);
  server.on("/rec/start", HTTP_GET, handleRecStart);
  server.on("/rec/stop", HTTP_GET, handleRecStop);
  server.on("/rec/status", HTTP_GET, handleRecStatus);
  server.on("/rec/download", HTTP_GET, handleRecDownload);
  server.on("/rec/list", HTTP_GET, handleRecList);
  server.on("/feeder/status", HTTP_GET, handleFeederStatus);
  server.on("/feeder/move", HTTP_GET, handleFeederMove);
  server.on("/feeder/swap", HTTP_GET, handleFeederSwap);
  server.on("/feeder/abort", HTTP_GET, handleFeederAbort);
  server.begin();
}

void handleServer() {
  server.handleClient();
}
