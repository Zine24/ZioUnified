import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => document.querySelectorAll(s);

// ======================== STATE ========================
const DEFAULT_PROFILES = [
  { id: "z1", name: "Z1-Shadow",     board: "RAMPS + CNC Shield", port: "COM4",  baud: 115200, bedX: 200, bedY: 200, maxZ: 150 },
  { id: "z2", name: "Z2-Rest",       board: "MKS ESP32-S3 DevKit",port: "COM11", baud: 250000, bedX: 235, bedY: 235, maxZ: 250 },
];
const state = {
  ip: localStorage.getItem("zio_ip") || "",
  view: "camera",
  espConnected: false,
  tickHandle: null,
  // serial
  serialPort: null, serialReader: null, serialConnected: false, serialBuffer: "",
  // feeders
  feeders: JSON.parse(localStorage.getItem("zio_feeders") || "null") || [
    { id: 0, name: "PLA",       color: "#ff0099", active: true,  purge_mm: 30, load_mm: 250, unload_mm: 250, lag_mm: 2.0, residual_mm: 2.0, transition_mm: 0.0, pressure: 1.0 },
    { id: 1, name: "PETG",      color: "#00fff0", active: false, purge_mm: 60, load_mm: 200, unload_mm: 200, lag_mm: 2.5, residual_mm: 3.0, transition_mm: 1.0, pressure: 1.05 },
    { id: 2, name: "TPU",       color: "#ffcc00", active: false, purge_mm: 80, load_mm: 150, unload_mm: 150, lag_mm: 4.0, residual_mm: 4.0, transition_mm: 2.0, pressure: 0.9 },
    { id: 3, name: "PolyCarb",  color: "#00ff66", active: false, purge_mm: 50, load_mm: 250, unload_mm: 250, lag_mm: 1.5, residual_mm: 1.5, transition_mm: 0.0, pressure: 1.15 },
  ],
  activeFeeder: 0,
  // profiles
  profiles: JSON.parse(localStorage.getItem("zio_profiles") || "null") || DEFAULT_PROFILES,
  activeProfileId: localStorage.getItem("zio_activeProfile") || "z2",
  // gcode 3d
  gcodeScene: null, gcodeCamera: null, gcodeRenderer: null, gcodeControls: null,
  gcodeBounds: null, gcodeLines: [], gcodeLayers: [], gcodeMaxLayer: 0, gcodeObject: null,
  // loaded file for printing
  loadedGcode: null, loadedFileName: "",
  // print queue
  queue: [],
  printEngine: { running: false, waitingOk: false, waitingSince: 0 },
};

// ======================== INDEXEDDB GCODE CACHE ========================
const GCDB = {
  _db: null,
  async _open() {
    if (this._db) return this._db;
    return new Promise((resolve, reject) => {
      const req = indexedDB.open("zio_gcode_cache", 1);
      req.onupgradeneeded = (e) => e.target.result.createObjectStore("gcode", { keyPath: "id" });
      req.onsuccess = (e) => { this._db = e.target.result; resolve(this._db); };
      req.onerror = () => resolve(null);
    });
  },
  async put(id, gcode) { try { const db = await this._open(); if (!db) return; await new Promise((res) => { const tx = db.transaction("gcode", "readwrite"); tx.objectStore("gcode").put({ id, gcode }); tx.oncomplete = res; tx.onerror = res; }); } catch {} },
  async get(id) { try { const db = await this._open(); if (!db) return null; return await new Promise((res) => { const tx = db.transaction("gcode", "readonly"); const req = tx.objectStore("gcode").get(id); req.onsuccess = () => res(req.result ? req.result.gcode : null); req.onerror = () => res(null); }); } catch { return null; } },
  async del(id) { try { const db = await this._open(); if (!db) return; await new Promise((res) => { const tx = db.transaction("gcode", "readwrite"); tx.objectStore("gcode").delete(id); tx.oncomplete = res; tx.onerror = res; }); } catch {} },
  async clear() { try { const db = await this._open(); if (!db) return; await new Promise((res) => { const tx = db.transaction("gcode", "readwrite"); tx.objectStore("gcode").clear(); tx.oncomplete = res; tx.onerror = res; }); } catch {} },
};

// ======================== UTILITIES ========================
function escapeHtml(s) { return String(s).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#039;"); }
function saveFeeders() { localStorage.setItem("zio_feeders", JSON.stringify(state.feeders)); }
const FEEDER_COLORS = ["#ff0099","#00fff0","#ffcc00","#00ff66"];
function feederColor(id) { return state.feeders[id] ? state.feeders[id].color : FEEDER_COLORS[id % FEEDER_COLORS.length]; }
function setStatus(text, kind) { try { const e=$("#status"); if(!e) { console.warn("setStatus: #status not found, text=", text); return; } e.textContent=text; e.classList.remove("status--ok","status--bad"); if(kind==="ok")e.classList.add("status--ok");if(kind==="bad")e.classList.add("status--bad"); } catch(ex) { console.error("setStatus error:", ex); } }
function baseUrl() { const i=state.ip.trim(); return i?`http://${i}`:null; }
function updateUrls() { try { const b=baseUrl(); const pe=$("#panelUrl");if(pe)pe.textContent=b?`${b}/`:"http://<ip>/"; const ie=$("#imuUrl");if(ie)ie.textContent=b?`${b}/imu`:"http://<ip>/imu"; const se=$("#streamUrl");if(se)se.textContent=b?`${b}:81/stream`:"http://<ip>:81/stream"; } catch(ex) { console.error("updateUrls:",ex); } }

// ======================== PROFILES ========================
function getActiveProfile() { return state.profiles.find(p => p.id === state.activeProfileId) || state.profiles[0]; }
function saveProfiles() { localStorage.setItem("zio_profiles", JSON.stringify(state.profiles)); localStorage.setItem("zio_activeProfile", state.activeProfileId); }
function populateProfileSelect() {
  const sel = document.getElementById("profileSelect");
  if (!sel) return;
  sel.innerHTML = "";
  for (const p of state.profiles) {
    const opt = document.createElement("option");
    opt.value = p.id;
    opt.textContent = p.name + " (" + p.port + " @ " + p.baud + ")";
    if (p.id === state.activeProfileId) opt.selected = true;
    sel.appendChild(opt);
  }
}
function applyProfileToSerialUI() {
  const p = getActiveProfile();
  const baudSel = document.getElementById("serialBaud");
  if (baudSel) { for (const o of baudSel.options) { if (parseInt(o.value,10) === p.baud) { o.selected = true; break; } } }
  const baudTop = document.getElementById("serialBaudTop");
  if (baudTop) { for (const o of baudTop.options) { if (parseInt(o.value,10) === p.baud) { o.selected = true; break; } } }
  const info = document.getElementById("serialProfileInfo");
  if (info) info.textContent = p.name + " | " + p.port + " @" + p.baud;
  // Update printer profile box
  const pi = document.getElementById("printerProfileInfo");
  if (pi) pi.textContent = p.name + " | Bed " + p.bedX + "x" + p.bedY + " Z" + p.maxZ + " | " + p.port + " @" + p.baud;
  // Update config fields
  ["bedX","bedY","bedZ","profilePort","serialBaudTop"].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    if (id === "profilePort") el.value = p.port;
    else if (id === "serialBaudTop") el.value = p.baud;
    else if (id === "bedX") el.value = p.bedX;
    else if (id === "bedY") el.value = p.bedY;
    else if (id === "bedZ") el.value = p.maxZ;
  });
}

// ======================== THEME & STARS ========================
(function initTheme() {
  const saved = localStorage.getItem("zio_theme") || "neon";
  document.documentElement.setAttribute("data-theme", saved);
  const ts = document.getElementById("themeSelect");
  if (ts) {
    ts.value = saved;
    ts.addEventListener("change", () => {
      document.documentElement.setAttribute("data-theme", ts.value);
      localStorage.setItem("zio_theme", ts.value);
    });
  }
})();

// ======================== TOOL TRACKING ========================
state.activeTool = -1; // -1 = unknown, 0-3 = tool index
state.lastToolChange = 0;

(function startStars() {
  const canvas = document.getElementById("starsCanvas");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  let w, h, stars = [];
  function resize() {
    w = canvas.width = window.innerWidth;
    h = canvas.height = window.innerHeight;
  }
  window.addEventListener("resize", resize);
  resize();
  for (let i = 0; i < 200; i++) {
    stars.push({ x: Math.random() * w, y: Math.random() * h, r: Math.random() * 1.5 + 0.3, a: Math.random(), s: Math.random() * 0.008 + 0.003 });
  }
  function draw() {
    ctx.clearRect(0, 0, w, h);
    for (const star of stars) {
      star.a += star.s;
      const alpha = 0.3 + 0.7 * (0.5 + 0.5 * Math.sin(star.a));
      ctx.globalAlpha = alpha;
      ctx.fillStyle = "#c0d0ff";
      ctx.beginPath();
      ctx.arc(star.x, star.y, star.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    requestAnimationFrame(draw);
  }
  draw();
})();

// ======================== VIEWS ========================
function showView(view) {
  state.view = view;
  $("#activeView").textContent = view;
  ["camera","printer","printq","serial","gcode3d","feeder","imu"].forEach(v => $(`#view-${v}`).classList.toggle("is-hidden",v!==view));
  if (view==="serial") listSerialPorts();
  if (view==="gcode3d" && state.gcodeRenderer) state.gcodeRenderer.setSize($("#gcode3dContainer").clientWidth, 480);
}

function connectEsp() {
  state.ip=$("#ip").value.trim(); localStorage.setItem("zio_ip",state.ip); updateUrls();
  const b=baseUrl(); if(!b){setStatus("Missing IP","bad");state.espConnected=false;return;}
  $("#stream").src=`${b}:81/stream`; setStatus("Connected","ok"); state.espConnected=true;
  if(state.tickHandle)clearInterval(state.tickHandle); state.tickHandle=setInterval(tick,200); tick();
}

// ======================== IMU ========================
async function tick() {
  const b=baseUrl(); if(!b) return;
  try {
    const r=await fetch(`${b}/api/imu`,{cache:"no-store"});
    if(!r.ok)throw Error(); const j=await r.json();
    $("#imuSummary").textContent=`Pitch ${j.pitch_deg.toFixed(1)} | Roll ${j.roll_deg.toFixed(1)} | Yaw ${j.yaw_deg.toFixed(1)}`;
    $("#imuOut").textContent=`ts_ms=${j.ts_ms}\npitch_deg=${j.pitch_deg.toFixed(2)} roll_deg=${j.roll_deg.toFixed(2)} yaw_deg=${j.yaw_deg.toFixed(2)}\nax_g=${j.ax_g.toFixed(3)} ay_g=${j.ay_g.toFixed(3)} az_g=${j.az_g.toFixed(3)}\ngx_dps=${j.gx_dps.toFixed(2)} gy_dps=${j.gy_dps.toFixed(2)} gz_dps=${j.gz_dps.toFixed(2)}\naltitude_m=${j.altitude_m} distance_m=${j.distance_m} speed_mps=${j.speed_mps}\n`;
    drawHorizon(j.pitch_deg, j.roll_deg);
  } catch(e) { $("#imuSummary").textContent="IMU offline"; if(state.view==="imu") $("#imuOut").textContent="Failed to fetch /api/imu"; }
}
function drawHorizon(p,d) { const c=$("#horizon"),ctx=c.getContext("2d"),w=c.width,h=c.height; ctx.clearRect(0,0,w,h);ctx.fillStyle="#070013";ctx.fillRect(0,0,w,h);ctx.strokeStyle="rgba(0,255,240,0.08)";for(let x=0;x<=w;x+=40){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,h);ctx.stroke()}for(let y=0;y<=h;y+=40){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(w,y);ctx.stroke()}const cx=w/2,cy=h/2+Math.max(-45,Math.min(45,d))*2,roll=d*Math.PI/180;const len=w*0.9,x1=cx-Math.cos(roll)*len/2,y1=cy-Math.sin(roll)*len/2,x2=cx+Math.cos(roll)*len/2,y2=cy+Math.sin(roll)*len/2;ctx.strokeStyle="#00fff0";ctx.lineWidth=3;ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.stroke();ctx.fillStyle="#ff0099";ctx.beginPath();ctx.arc(cx,h/2,5,0,Math.PI*2);ctx.fill();ctx.fillStyle="rgba(242,242,255,0.9)";ctx.font="16px ui-monospace,monospace";ctx.fillText(`PITCH ${p.toFixed(1)} deg`,14,22);ctx.fillText(`ROLL  ${d.toFixed(1)} deg`,14,44); }

// ======================== SERIAL ========================
let _serialBackend = "web"; // "web" | "proxy"
let _serialProxyPoll = null;
const _serialPorts = []; // parallel array matching #serialPorts options (web backend)

async function detectSerialBackend() {
  // Try proxy first (Python launcher with pyserial)
  try {
    const r = await fetch("/api/serial/status");
    if (r.ok) {
      const j = await r.json();
      if (j.ok) { _serialBackend = "proxy"; return; }
    }
  } catch (e) { console.log("Proxy backend unavailable:", e.message); }
  _serialBackend = navigator.serial ? "web" : null;
  console.log("Serial backend:", _serialBackend);
}

async function listSerialPorts() {
  try {
    const sel = $("#serialPorts");
    sel.innerHTML = '<option value="">-- Select port --</option>';
    _serialPorts.length = 0;
    // Try proxy backend first
    try {
      const r = await fetch("/api/serial/ports");
      if (r.ok) {
        const j = await r.json();
        if (j.ok) {
          for (const p of j.ports) {
            const opt = document.createElement("option");
            opt.value = p.device;
            opt.textContent = p.device + " — " + p.description;
            sel.appendChild(opt);
          }
          return;
        }
      }
    } catch {}
    // Fallback: Web Serial API
    if (navigator.serial) {
      const ports = await navigator.serial.getPorts();
      for (const p of ports) {
        _serialPorts.push(p);
        const info = p.getInfo();
        const label = info.usbProductId
          ? `USB ${info.usbVendorId.toString(16)}:${info.usbProductId.toString(16)}`
          : "Unknown serial";
        const opt = document.createElement("option");
        opt.value = String(_serialPorts.length - 1);
        opt.textContent = label;
        sel.appendChild(opt);
      }
    }
  } catch(e) { appendSerialOutput("[listSerialPorts error: " + e.message + "]\n"); }
}
async function scanSerialPort() {
  setStatus("Scanning...","ok");
  try {
    const r = await fetch("/api/serial/ports");
    if (r.ok) {
      const j = await r.json();
      if (j.ok) {
        _serialBackend = "proxy";
        const sel = $("#serialPorts");
        sel.innerHTML = '<option value="">-- Select port --</option>';
        if (j.ports.length === 0) {
          setStatus("No COM ports found","bad");
        } else {
          for (const p of j.ports) {
            const opt = document.createElement("option");
            opt.value = p.device;
            opt.textContent = p.device + " — " + p.description;
            sel.appendChild(opt);
          }
          setStatus("Found " + j.ports.length + " port(s)","ok");
        }
        return;
      }
    }
  } catch(e) { /* proxy not available */ }
  if (navigator.serial) {
    _serialBackend = "web";
    try {
      await navigator.serial.requestPort();
      await listSerialPorts();
      setStatus("Port scan complete","ok");
    } catch(e) {
      if (e.name !== "NotFoundError") setStatus("Scan error: " + e.message,"bad");
    }
    return;
  }
  setStatus("No serial backend available","bad");
}
function appendSerialOutput(text) { try { const e=$("#serialOutput"); if(!e) return; e.textContent+=text; if(e.textContent.length>50000) e.textContent=e.textContent.slice(-30000); e.scrollTop=e.scrollHeight; } catch(ex) { console.error("appendSerialOutput:", ex); } }

async function connectSerial() {
  try {
    const sel = $("#serialPorts");
    if (!sel) { alert("ERROR: #serialPorts not found"); return; }
    const baudEl = $("#serialBaud");
    if (!baudEl) { alert("ERROR: #serialBaud not found"); return; }
    const baud = parseInt(baudEl.value, 10);
    const portName = sel.value;
    if (!portName) { setStatus("Select a port first","bad"); alert("Select a port"); return; }
    setStatus("Connecting to " + portName + "...","ok");
    alert("Connecting to " + portName + " @ " + baud);
    // Try proxy backend first
    const test = await fetch("/api/serial/status");
    alert("Proxy status: " + (test.ok ? "available" : "unavailable"));
    if (test.ok) {
      const r = await fetch("/api/serial/connect", {
        method: "POST", headers: {"Content-Type":"application/json"},
        body: JSON.stringify({port: portName, baud})
      });
      const j = await r.json();
      alert("Connect response: " + JSON.stringify(j));
      if (!j.ok) { setStatus("ERROR: " + j.error,"bad"); return; }
      state.serialConnected = true; state.serialPort = { _proxy: true };
      $("#serialConnect").disabled=true; $("#serialDisconnect").disabled=false; $("#serialInput").disabled=false; $("#serialSend").disabled=false;
      setStatus("Connected to " + portName,"ok");
      _startProxyPoll();
      setTimeout(()=>sendSerialCommand("M27"),2000); setTimeout(()=>sendSerialCommand("M105"),2500);
      return;
    }
  } catch(e) { alert("PROXY ERROR: " + e.message); setStatus("Proxy error: " + e.message,"bad"); }
  // Fallback: Web Serial API
  if (navigator.serial) {
    try {
      let port;
      if ($("#serialPorts").value !== "") {
        port = _serialPorts[parseInt($("#serialPorts").value, 10)];
      } else {
        port = await navigator.serial.requestPort();
      }
      await port.open({baudRate:baud});
      state.serialPort=port; state.serialConnected=true; state.serialBuffer="";
      $("#serialConnect").disabled=true; $("#serialDisconnect").disabled=false; $("#serialInput").disabled=false; $("#serialSend").disabled=false;
      setStatus("Connected via Web Serial","ok"); readSerialLoop();
      setTimeout(()=>sendSerialCommand("M27"),2000); setTimeout(()=>sendSerialCommand("M105"),2500);
    } catch(e) { alert("WEB SERIAL ERROR: " + e.message); setStatus("Web Serial error: " + e.message,"bad"); }
  }
}

function _startProxyPoll() {
  if (_serialProxyPoll) clearInterval(_serialProxyPoll);
  _serialProxyPoll = setInterval(async () => {
    try {
      const r = await fetch("/api/serial/read");
      const j = await r.json();
      if (!j.ok) { _detectProxyDisconnect(); return; }
      if (j.data) {
        const lines = j.data.split("\n");
        for (let i = 0; i < lines.length; i++) {
          const l = lines[i].trim();
          if (l) appendSerialOutput(l + "\n");
        }
        parsePrinterResponse(j.data);
        if (state.printEngine.waitingOk && (j.data.includes("ok") || j.data.includes("Error"))) {
          state.printEngine.waitingOk = false;
        }
      }
    } catch { _detectProxyDisconnect(); }
  }, 100);
}
async function _detectProxyDisconnect() {
  try {
    const r = await fetch("/api/serial/status");
    const j = await r.json();
    if (!j.connected && state.serialConnected) {
      appendSerialOutput("[Serial disconnected]\n");
      state.serialConnected = false;
      if (_serialProxyPoll) { clearInterval(_serialProxyPoll); _serialProxyPoll = null; }
      $("#serialConnect").disabled=false; $("#serialDisconnect").disabled=true; $("#serialInput").disabled=true; $("#serialSend").disabled=true;
      renderPrintQueue();
    }
  } catch {}
}

async function readSerialLoop() {
  const decoder=new TextDecoder();
  while(state.serialPort && state.serialPort.readable) {
    try {
      const reader=state.serialPort.readable.getReader(); state.serialReader=reader;
      while(true) {
        const {value,done}=await reader.read(); if(done) break;
        const text=decoder.decode(value); state.serialBuffer+=text;
        const lines=state.serialBuffer.split("\n");
        if(lines.length>1) { for(let i=0;i<lines.length-1;i++){const l=lines[i].trim();if(l)appendSerialOutput(l+"\n");} state.serialBuffer=lines[lines.length-1]; }
        parsePrinterResponse(text);
        if(state.printEngine.waitingOk && (text.includes("ok") || text.includes("Error"))) {
          state.printEngine.waitingOk = false;
        }
      }
      reader.releaseLock();
    } catch(e) { if(e.message!=="The device has been lost.") appendSerialOutput(`[Read error: ${e.message}]\n`); break; }
  }
}

async function sendSerialCommand(cmd) {
  if (!state.serialConnected) return;
  appendSerialOutput(`> ${cmd}\n`);
  // Try proxy backend
  if (state.serialPort && state.serialPort._proxy) {
    try {
      await fetch("/api/serial/send", {
        method: "POST", headers: {"Content-Type":"application/json"},
        body: JSON.stringify({cmd})
      });
    } catch(e) { appendSerialOutput(`[Send error: ${e.message}]\n`); }
  } else if (state.serialPort) {
    const encoder=new TextEncoder();
    try { const writer=state.serialPort.writable.getWriter(); await writer.write(encoder.encode(cmd+"\n")); writer.releaseLock(); }
    catch(e) { appendSerialOutput(`[Send error: ${e.message}]\n`); }
  }
}

async function disconnectSerial() {
  if (state.serialPort && state.serialPort._proxy) {
    if (_serialProxyPoll) { clearInterval(_serialProxyPoll); _serialProxyPoll = null; }
    try { await fetch("/api/serial/disconnect", {method:"POST"}); } catch {}
    state.serialPort = null;
  } else {
    if(state.serialReader){try{await state.serialReader.cancel()}catch{}state.serialReader=null}
    if(state.serialPort){try{await state.serialPort.close()}catch{}state.serialPort=null}
  }
  state.serialConnected=false; state.printEngine.running=false; state.printEngine.waitingOk=false;
  $("#serialConnect").disabled=false;$("#serialDisconnect").disabled=true;$("#serialInput").disabled=true;$("#serialSend").disabled=true;
  appendSerialOutput("[Disconnected]\n"); renderPrintQueue();
}

// ======================== SD CARD ========================
let _sdFiles = [];
async function listSdFiles() {
  _sdFiles = [];
  const sel = $("#sdFileList");
  sel.innerHTML = '<option value="">-- Listing... --</option>';
  $("#sdStatus").textContent = "Listing...";
  state._expectSdListing = true;
  sendSerialCommand("M20");
  // Timeout: clear expectation after 5s
  setTimeout(() => {
    if (state._expectSdListing) {
      state._expectSdListing = false;
      if (_sdFiles.length === 0) {
        sel.innerHTML = '<option value="">-- No files or SD not ready --</option>';
        $("#sdStatus").textContent = "No files";
      }
    }
  }, 5000);
}
function handleSdListing(text) {
  // Called from parsePrinterResponse with each line of M20 output
  if (!state._expectSdListing) return;
  const m = text.match(/^(.+?)\s+(\d+)$/);
  if (m) {
    _sdFiles.push(m[1]);
    const sel = $("#sdFileList");
    const opt = document.createElement("option");
    opt.value = m[1];
    opt.textContent = m[1] + " (" + m[2] + " bytes)";
    sel.appendChild(opt);
    $("#sdStatus").textContent = _sdFiles.length + " file(s)";
    document.getElementById("sdPrintBtn").disabled = false;
  } else if (text.includes("End file list")) {
    state._expectSdListing = false;
    if (_sdFiles.length === 0) {
      $("#sdFileList").innerHTML = '<option value="">-- No files found --</option>';
      $("#sdStatus").textContent = "No files";
    }
  }
}
async function printSdFile() {
  const sel = $("#sdFileList");
  const file = sel.value;
  if (!file) { setStatus("Select an SD file first","bad"); return; }
  setStatus("Printing " + file + " from SD...","ok");
  sendSerialCommand("M23 " + file);
  await new Promise(r => setTimeout(r, 500));
  sendSerialCommand("M24");
}
async function stopSdPrint() {
  sendSerialCommand("M25");
  setStatus("SD print paused","ok");
}

// ======================== PRINTER RESPONSE PARSER ========================
function parsePrinterResponse(text) {
  const tMatch=text.match(/T:([\d.]+)\s*\/([\d.]+)\s*B:([\d.]+)\s*\/([\d.]+)/);
  if(tMatch) $("#printerTemps").textContent=`Hotend: ${tMatch[1]}C / ${tMatch[2]}C\nBed: ${tMatch[3]}C / ${tMatch[4]}C`;
  const pMatch=text.match(/X:([\d.-]+)\s+Y:([\d.-]+)\s+Z:([\d.-]+)/);
  if(pMatch) $("#printerPos").textContent=`X: ${pMatch[1]}  Y: ${pMatch[2]}  Z: ${pMatch[3]}`;
  // Track position for active print
  const posFull=text.match(/X:([\d.-]+)\s+Y:([\d.-]+)\s+Z:([\d.-]+)\s+E:([\d.-]+)/);
  if(posFull) {
    const active=getActiveSession();
    if(active) { active.pos={x:parseFloat(posFull[1]),y:parseFloat(posFull[2]),z:parseFloat(posFull[3]),e:parseFloat(posFull[4])}; }
  }
  if(text.trim()) {
    const lines=text.trim().split("\n").filter(l=>l.trim());
    if(lines.length) {
      $("#printerLastResp").textContent=lines[lines.length-1].trim();
      if(text.includes("ok")) $("#printerState").textContent="Operational";
      if(text.includes("Error")) $("#printerState").textContent="Error";
      if(text.includes("Not SD printing")) $("#printerState").textContent="Operational";
      else if(text.includes("SD printing")) $("#printerState").textContent="SD Printing (card)";
    }
  }
  // Track active tool from T{n} commands echoed back or from response
  const tResp = text.match(/(?<!\w)([Tt])([0-3])\b/);
  if (tResp && tResp[1].toUpperCase() === 'T') {
    state.activeTool = parseInt(tResp[2], 10);
    state.lastToolChange = Date.now();
    updateFeederToolStatus();
  }
  // SD file listing parsing
  handleSdListing(text);
}
function updateFeederToolStatus() {
  const d = document.getElementById("activeToolDisplay");
  const n = document.getElementById("activeToolName");
  if (d) d.textContent = state.activeTool >= 0 ? `T${state.activeTool}` : "T?";
  if (n) {
    const f = state.feeders.find(f => f.id === state.activeTool);
    n.textContent = f ? f.name : "unknown";
  }
  renderFeederMinis();
}

// ======================== PRINT QUEUE ENGINE ========================
const QUEUE_KEY = "zio_print_queue";

async function loadQueue() {
  try { const raw = localStorage.getItem(QUEUE_KEY); if (raw) { const q = JSON.parse(raw); if (Array.isArray(q)) { state.queue = q; await Promise.all(state.queue.filter(s=>s.hasGcode).map(async s=>{s.gcode=await GCDB.get(s.id)})); return; } } } catch {}
  state.queue = [];
}
function saveQueue() {
  const meta = state.queue.map(s => {
    const { gcode, ...rest } = s;
    return { ...rest, hasGcode: !!gcode };
  });
  try { localStorage.setItem(QUEUE_KEY, JSON.stringify(meta)); } catch {}
  for (const s of state.queue) {
    if (s.gcode) GCDB.put(s.id, s.gcode);
    else GCDB.del(s.id);
  }
}
function genId() { return Date.now().toString(36) + Math.random().toString(36).slice(2,6); }
function getActiveSession() { return state.queue.find(s => s.status === "printing" || s.status === "paused"); }
function getNextQueued() { return state.queue.find(s => s.status === "queued"); }

function addPrintToQueue(fileName, gcodeContent) {
  const lines = gcodeContent.split("\n");
  const total = lines.length;
  const session = {
    id: genId(),
    fileName,
    totalLines: total,
    currentLine: 0,
    status: "queued",
    pos: null,
    progress: 0,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    elapsedMs: 0,
    startTime: null,
    gcode: gcodeContent,
  };
  state.queue.push(session);
  saveQueue();
  renderPrintQueue();
  return session;
}

function removeFromQueue(id) {
  const idx = state.queue.findIndex(s => s.id === id);
  if (idx === -1) return;
  const s = state.queue[idx];
  if (s.status === "printing") { stopPrintEngine(); }
  GCDB.del(s.id);
  state.queue.splice(idx, 1);
  saveQueue(); renderPrintQueue();
}

function clearCompleted() {
  const removed = state.queue.filter(s => s.status === "completed" || s.status === "failed");
  for (const s of removed) GCDB.del(s.id);
  state.queue = state.queue.filter(s => s.status !== "completed" && s.status !== "failed");
  saveQueue(); renderPrintQueue();
}

function clearAllQueue() {
  const active = getActiveSession();
  if (active) { stopPrintEngine(); }
  GCDB.clear();
  state.queue = [];
  saveQueue(); renderPrintQueue();
}

function stopPrintEngine() {
  state.printEngine.running = false;
  state.printEngine.waitingOk = false;
  state.printEngine.waitingSince = 0;
}

async function startPrint(id) {
  const session = state.queue.find(s => s.id === id);
  if (!session) return;
  if (!state.serialConnected) { setStatus("Connect serial first","bad"); return; }
  if (!session.gcode) { setStatus("Missing G-code: re-add file","bad"); session.status="failed"; session.updatedAt=Date.now(); saveQueue(); renderPrintQueue(); return; }

  // Check if we're resuming from pause
  const isResume = session.status === "paused" && session.currentLine > 0;

  session.status = "printing";
  session.startTime = session.startTime || Date.now();
  session.updatedAt = Date.now();
  if (!session.pos) session.pos = {x:0,y:0,z:0,e:0};
  state.printEngine.running = true;
  state.printEngine.waitingOk = false;

  saveQueue();
  renderPrintQueue();

  // If resuming, send recovery commands first
  if (isResume && session.pos) {
    await sendSerialCommand("G91"); // relative
    await sendSerialCommand("G1 Z5 F300"); // lift Z
    await sendSerialCommand("G90"); // back to absolute
    // Move back to last position
    await sendSerialCommand(`G1 X${session.pos.x} Y${session.pos.y} F3000`);
    await sendSerialCommand(`G1 Z${session.pos.z} F300`);
  }

  // Start sending lines
  printTick();
}

async function pausePrint() {
  const session = getActiveSession();
  if (!session || session.status !== "printing") return;
  session.status = "paused";
  session.updatedAt = Date.now();
  if (session.startTime) session.elapsedMs += Date.now() - session.startTime;
  session.startTime = null;
  stopPrintEngine();
  // Send pause + save position
  await sendSerialCommand("M25");
  await sendSerialCommand("M114");
  saveQueue(); renderPrintQueue();
}

async function resumePrint(id) {
  const session = state.queue.find(s => s.id === id);
  if (!session || session.status !== "paused") return;
  if (!state.serialConnected) { setStatus("Connect serial first","bad"); return; }
  if (!session.gcode) { reloadGcodeForSession(session.id, ()=>resumePrint(session.id)); return; }
  await startPrint(session.id);
}

function retryPrint(id) {
  const session = state.queue.find(s => s.id === id);
  if (!session) return;
  if (!state.serialConnected) { setStatus("Connect serial first","bad"); return; }
  if (!session.gcode) { reloadGcodeForSession(id, ()=>retryPrint(id)); return; }
  session.status = "queued";
  session.currentLine = 0;
  session.progress = 0;
  session.pos = null;
  session.elapsedMs = 0;
  session.startTime = null;
  session.updatedAt = Date.now();
  saveQueue(); renderPrintQueue();
  startPrint(id);
}

async function cancelPrint() {
  const session = getActiveSession();
  if (!session) return;
  session.status = "cancelled";
  session.updatedAt = Date.now();
  if (session.startTime) session.elapsedMs += Date.now() - session.startTime;
  session.startTime = null;
  stopPrintEngine();
  await sendSerialCommand("M25"); // pause
  await sendSerialCommand("G91");
  await sendSerialCommand("G1 Z10 F300"); // lift
  await sendSerialCommand("G90");
  await sendSerialCommand("G28 X Y"); // park
  saveQueue(); renderPrintQueue();
}

async function printTick() {
  if (!state.printEngine.running) return;
  const session = getActiveSession();
  if (!session || session.status !== "printing") { state.printEngine.running = false; return; }

  const lines = session.gcode ? session.gcode.split("\n") : [];
  if (session.currentLine >= lines.length) {
    session.status = "completed";
    session.updatedAt = Date.now();
    if (session.startTime) session.elapsedMs += Date.now() - session.startTime;
    session.startTime = null;
    session.progress = 100;
    state.printEngine.running = false;
    saveQueue(); renderPrintQueue();
    await sendSerialCommand("M84");
    const next = getNextQueued();
    if (next) {
      appendSerialOutput(`[Auto-starting next: ${next.fileName}]\n`);
      setTimeout(() => startPrint(next.id), 2000);
    }
    return;
  }

  // Wait for "ok" from previous command (with 10s timeout)
  if (state.printEngine.waitingOk) {
    if (!state.printEngine.waitingSince) state.printEngine.waitingSince = Date.now();
    if (Date.now() - state.printEngine.waitingSince > 10000) {
      appendSerialOutput("[WARN] No OK from printer for 10s, skipping wait\n");
      state.printEngine.waitingOk = false;
      state.printEngine.waitingSince = 0;
    } else {
      setTimeout(printTick, 100);
      return;
    }
  }
  state.printEngine.waitingSince = 0;

  // Find next non-empty, non-comment G-code line
  let line = "";
  let lineIdx = session.currentLine;
  while (lineIdx < lines.length) {
    const raw = lines[lineIdx];
    const trimmed = raw.replace(/;.*$/, "").trim();
    lineIdx++;
    if (trimmed && trimmed[0] !== '(') {
      line = trimmed;
      break;
    }
  }
  session.currentLine = lineIdx;

  session.progress = Math.min(99, Math.round((session.currentLine / session.totalLines) * 100));
  session.updatedAt = Date.now();

  if (line) {
    // Validate against bed bounds
    const p = getActiveProfile();
    const xB=line.match(/X([\d.-]+)/),yB=line.match(/Y([\d.-]+)/),zB=line.match(/Z([\d.-]+)/);
    let blocked = false;
    if (p) {
      if (xB && parseFloat(xB[1]) > p.bedX) { appendSerialOutput("[BLOCKED] X" + xB[1] + " exceeds bed " + p.bedX + "mm\n"); blocked = true; }
      if (yB && parseFloat(yB[1]) > p.bedY) { appendSerialOutput("[BLOCKED] Y" + yB[1] + " exceeds bed " + p.bedY + "mm\n"); blocked = true; }
      if (zB && parseFloat(zB[1]) > p.maxZ) { appendSerialOutput("[BLOCKED] Z" + zB[1] + " exceeds max " + p.maxZ + "mm\n"); blocked = true; }
    }
    if (!blocked) {
      state.printEngine.waitingOk = true;
      state.printEngine.waitingSince = Date.now();
      await sendSerialCommand(line);
      if(xB||yB||zB){if(!session.pos)session.pos={};if(xB)session.pos.x=parseFloat(xB[1]);if(yB)session.pos.y=parseFloat(yB[1]);if(zB)session.pos.z=parseFloat(zB[1]);}
    }
  }

  if (session.currentLine % 20 === 0) sendSerialCommand("M114");
  if (session.currentLine % 10 === 0) renderPrintQueue();
  updatePrintMini();

  setTimeout(printTick, 30);
}

// ======================== PRINT QUEUE RENDER ========================
function renderPrintQueue() {
  const active = getActiveSession();
  // Active print panel
  const apc = $("#activePrintContent");
  if (active) {
    const pct = active.progress || 0;
    const elapsed = active.startTime ? (active.elapsedMs + Date.now() - active.startTime) : active.elapsedMs;
    const eta = active.totalLines > 0 && active.currentLine > 0
      ? Math.round((elapsed / active.currentLine) * (active.totalLines - active.currentLine) / 1000)
      : 0;
    const pos = active.pos ? `X${active.pos.x.toFixed(1)} Y${active.pos.y.toFixed(1)} Z${active.pos.z.toFixed(1)}` : "---";
    apc.innerHTML = `
      <div class="printActiveHeader">
        <span class="printActiveName">${escapeHtml(active.fileName)}</span>
        <span class="printActiveStatus ${active.status}">${active.status.toUpperCase()}</span>
      </div>
      <div class="progressBar"><div class="progressFill" style="width:${pct}%"></div></div>
      <div class="printActiveStats">
        <span>${active.currentLine} / ${active.totalLines} lines</span>
        <span>${pct}%</span>
        <span>${Math.floor(elapsed/60000)}m ${Math.floor((elapsed%60000)/1000)}s</span>
        ${eta > 0 ? `<span>ETA ~${Math.floor(eta/60)}m ${eta%60}s</span>` : ""}
      </div>
      <div class="printActivePos mono">${pos}</div>
      ${active.status==="paused" && !active.gcode ? `<div class="muted" style="margin:6px 0 2px">⚠ G-code not in memory. Load file to resume.</div>` : ""}
      <div class="row" style="margin:6px 0 0">
        ${active.status==="printing" ? `<button class="btn btn--mini" data-pause>Pause</button>` : ""}
        ${active.status==="paused" && active.gcode ? `<button class="btn btn--mini" data-resume="${active.id}">Resume</button>` : ""}
        ${active.status==="paused" && !active.gcode ? `<button class="btn btn--mini" data-reload="${active.id}">Load & Resume</button>` : ""}
        <button class="btn btn--mini" data-cancel="${active.id}">Cancel</button>
      </div>
    `;
    // Wire events
    const pauseBtn = apc.querySelector("[data-pause]");
    if (pauseBtn) pauseBtn.addEventListener("click", pausePrint);
    const resumeBtn = apc.querySelector("[data-resume]");
    if (resumeBtn) resumeBtn.addEventListener("click", () => resumePrint(resumeBtn.dataset.resume));
    const cancelBtn = apc.querySelector("[data-cancel]");
    if (cancelBtn) cancelBtn.addEventListener("click", cancelPrint);
    const reloadBtn = apc.querySelector("[data-reload]");
    if (reloadBtn) reloadBtn.addEventListener("click", () => reloadGcodeForSession(reloadBtn.dataset.reload, (s) => startPrint(s.id)));
  } else {
    apc.innerHTML = '<div class="muted">No active print. Add files from 3D Viewer.</div>';
  }

  // Queue list
  const list = $("#printQueueList"); list.innerHTML = "";
  if (state.queue.length === 0) {
    list.innerHTML = '<div class="printQueueEmpty">Queue is empty.</div>';
  } else {
    for (const s of state.queue) {
      if (s.status === "printing" || s.status === "paused") continue; // shown in active panel
      const card = document.createElement("div");
      card.className = `printQueueItem ${s.status}`;
      const pct = s.progress || 0;
      card.innerHTML = `
        <div class="printQueueItem__header">
          <span class="printQueueItem__name">${escapeHtml(s.fileName)}</span>
          <span class="printQueueItem__status">${s.status}</span>
        </div>
        ${s.status === "completed" || s.status === "failed" || s.status === "cancelled" ? `
          <div class="progressBar"><div class="progressFill" style="width:${pct}%"></div></div>
          <div class="printQueueItem__meta">${pct}% &middot; ${s.currentLine}/${s.totalLines}</div>
        ` : `
          <div class="printQueueItem__meta">${s.totalLines} lines</div>
        `}
        <div class="printQueueItem__actions">
          ${s.status === "failed" && s.gcode ? `<button class="btn btn--mini" data-retry="${s.id}">Retry</button>` : ""}
          ${s.status === "failed" && !s.gcode ? `<button class="btn btn--mini" data-reloadretry="${s.id}">Load & Retry</button>` : ""}
          ${s.status === "queued" && !s.gcode ? `<button class="btn btn--mini" data-reloadprint="${s.id}">Load & Print</button>` : ""}
          ${s.status === "queued" && s.gcode ? `<button class="btn btn--mini" data-print="${s.id}">Print</button>` : ""}
          ${s.status === "queued" ? `<button class="btn btn--mini" data-moveup="${s.id}" ${state.queue.indexOf(s)===0?'disabled':''}>&uarr;</button>` : ""}
          ${s.status === "queued" ? `<button class="btn btn--mini" data-movedown="${s.id}" ${state.queue.indexOf(s)===state.queue.length-1?'disabled':''}>&darr;</button>` : ""}
          <button class="btn btn--mini" data-remove="${s.id}">${s.status==="queued"?"Remove":"Del"}</button>
        </div>
      `;
      list.appendChild(card);
    }
  }

  // Wire queue events
  list.querySelectorAll("[data-print]").forEach(b => b.addEventListener("click", () => startPrint(b.dataset.print)));
  list.querySelectorAll("[data-remove]").forEach(b => b.addEventListener("click", () => removeFromQueue(b.dataset.remove)));
  list.querySelectorAll("[data-moveup]").forEach(b => b.addEventListener("click", () => { const idx=state.queue.findIndex(s=>s.id===b.dataset.moveup); if(idx>0){[state.queue[idx-1],state.queue[idx]]=[state.queue[idx],state.queue[idx-1]]; saveQueue();renderPrintQueue();}}));
  list.querySelectorAll("[data-movedown]").forEach(b => b.addEventListener("click", () => { const idx=state.queue.findIndex(s=>s.id===b.dataset.movedown); if(idx<state.queue.length-1){[state.queue[idx],state.queue[idx+1]]=[state.queue[idx+1],state.queue[idx]]; saveQueue();renderPrintQueue();}}));

  list.querySelectorAll("[data-retry]").forEach(b => b.addEventListener("click", () => retryPrint(b.dataset.retry)));
  list.querySelectorAll("[data-reloadretry]").forEach(b => b.addEventListener("click", () => reloadGcodeForSession(b.dataset.reloadretry, (s) => retryPrint(s.id))));
  list.querySelectorAll("[data-reloadprint]").forEach(b => b.addEventListener("click", () => reloadGcodeForSession(b.dataset.reloadprint, (s) => startPrint(s.id))));

  // Count
  $("#printQueueCount").textContent = `${state.queue.filter(s=>s.status==="queued").length} queued, ${state.queue.filter(s=>s.status==="completed").length} done`;
}

function updatePrintMini() {
  const active = getActiveSession();
  const el = $("#printMiniContent");
  if (active) {
    const pct = active.progress || 0;
    const elapsed = active.startTime ? (active.elapsedMs + Date.now() - active.startTime) : active.elapsedMs;
    el.innerHTML = `
      <div style="margin-bottom:4px">${escapeHtml(active.fileName)}</div>
      <div class="progressBar" style="height:6px"><div class="progressFill" style="width:${pct}%;height:6px"></div></div>
      <div style="display:flex;justify-content:space-between;margin-top:4px">
        <span>${pct}%</span>
        <span>${Math.floor(elapsed/60000)}m ${Math.floor((elapsed%60000)/1000)}s</span>
      </div>
    `;
  } else {
    el.textContent = "No active print";
  }
}

// ======================== ESP FETCH ========================
async function espFetch(path) { const b=baseUrl(); if(!b){setStatus("No ESP IP","bad");return null;} try{const r=await fetch(`${b}${path}`,{cache:"no-store"});const t=await r.text();return {ok:r.ok,status:r.status,text:t};}catch(e){return {ok:false,status:0,text:e.message};} }

async function sendFeederHTTP(id, mm, vel) {
  const b=baseUrl(); if(!b){setStatus("No ESP IP","bad");return;}
  try {
    const r=await fetch(`${b}/feeder`,{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:`n=${id}&mm=${mm}&vel=${vel||200}`});
    const j=await r.json();
    if(j.ok) setStatus(`F${id} moved ${mm}mm`,"ok"); else setStatus(`F${id} error: ${j.error||r.status}`,"bad");
  } catch(e) { setStatus(`F${id} HTTP error`,"bad"); }
}
async function feederAbort(id) {
  const b=baseUrl(); if(!b) return;
  try { await fetch(`${b}/feeder/abort`); setStatus(`F${id} stopped`,"ok"); } catch(e) { setStatus("Abort fail","bad"); }
}

// ======================== GCODE 3D VIEWER ========================
function initGcodeViewer() {
  const c=$("#gcode3dContainer"); const w=c.clientWidth||800,h=480;
  const scene=new THREE.Scene(); scene.background=new THREE.Color(0x050010);
  const camera=new THREE.PerspectiveCamera(45,w/h,0.1,10000); camera.position.set(200,150,200);
  const renderer=new THREE.WebGLRenderer({antialias:true}); renderer.setSize(w,h); renderer.setPixelRatio(window.devicePixelRatio); c.appendChild(renderer.domElement);
  const controls=new OrbitControls(camera,renderer.domElement); controls.target.set(0,0,0); controls.update();
  scene.add(new THREE.AmbientLight(0x404060));
  const d1=new THREE.DirectionalLight(0xffffff,1); d1.position.set(1,2,1); scene.add(d1);
  const d2=new THREE.DirectionalLight(0x88aaff,0.5); d2.position.set(-1,-1,-1); scene.add(d2);
  scene.add(new THREE.GridHelper(400,20,0x00fff0,0x333366));
  state.gcodeScene=scene; state.gcodeCamera=camera; state.gcodeRenderer=renderer; state.gcodeControls=controls;
  animateGcode();
}
function animateGcode() { if(!state.gcodeRenderer)return; requestAnimationFrame(animateGcode); state.gcodeControls.update(); state.gcodeRenderer.render(state.gcodeScene,state.gcodeCamera); }

function parseGcode(text) {
  const lines=text.split("\n"); const moves=[]; let currentExtruder=0, cx=0,cy=0,cz=0;
  let minX=Infinity,maxX=-Infinity,minY=Infinity,maxY=-Infinity,minZ=Infinity,maxZ=-Infinity;
  for(const raw of lines) {
    const line=raw.replace(/;.*$/,"").trim(); if(!line||line[0]==='(') continue;
    const tokens=line.split(/\s+/), cmd=tokens[0];
    if(cmd==='T0'){currentExtruder=0;continue}if(cmd==='T1'){currentExtruder=1;continue}if(cmd==='T2'){currentExtruder=2;continue}if(cmd==='T3'){currentExtruder=3;continue}
    if(cmd!=='G0'&&cmd!=='G1') continue;
    let has=false,nx=cx,ny=cy,nz=cz;
    for(let i=1;i<tokens.length;i++){const t=tokens[i];if(t[0]==='X'){nx=parseFloat(t.slice(1))||0;has=true}if(t[0]==='Y'){ny=parseFloat(t.slice(1))||0;has=true}if(t[0]==='Z'){nz=parseFloat(t.slice(1))||0;has=true}}
    if(!has) continue;
    moves.push({x1:cx,y1:cy,z1:cz,x2:nx,y2:ny,z2:nz,extruder:currentExtruder});
    cx=nx;cy=ny;cz=nz; if(nx<minX)minX=nx;if(nx>maxX)maxX=nx;if(ny<minY)minY=ny;if(ny>maxY)maxY=ny;if(nz<minZ)minZ=nz;if(nz>maxZ)maxZ=nz;
  }
  return {moves,bounds:{minX,maxX,minY,maxY,minZ,maxZ}};
}
function buildGcodeLayers(moves) { const map=new Map(); for(const m of moves){const z=Math.round((m.z1+m.z2)/2*10)/10;if(!map.has(z))map.set(z,[]);map.get(z).push(m)} return Array.from(map.entries()).sort((a,b)=>a[0]-b[0]); }
function renderGcodeToLayer(layerIndex) {
  const scene=state.gcodeScene; if(!scene) return;
  if(state.gcodeObject){scene.remove(state.gcodeObject);state.gcodeObject=null}
  const layers=state.gcodeLayers; if(!layers.length) return;
  const target=Math.min(layerIndex,layers.length-1); const group=new THREE.Group();
  for(let li=0;li<=target;li++) {
    const [,moves]=layers[li]; const byExt=[[],[],[],[]]; for(const m of moves){if(m.extruder<4)byExt[m.extruder].push(m)}
    for(let e=0;e<4;e++){const em=byExt[e];if(!em.length)continue;const color=feederColor(e);const positions=[];for(const m of em){positions.push(m.x1,m.y1,m.z1,m.x2,m.y2,m.z2)}const geom=new THREE.BufferGeometry();geom.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));group.add(new THREE.LineSegments(geom,new THREE.LineBasicMaterial({color:new THREE.Color(color)})))}
  }
  scene.add(group); state.gcodeObject=group;
  const b=state.gcodeBounds; if(b){const cx=(b.maxX+b.minX)/2,cy=(b.maxY+b.minY)/2,cz=(b.maxZ+b.minZ)/2,size=Math.max(b.maxX-b.minX,b.maxY-b.minY,b.maxZ-b.minZ)*0.8;state.gcodeControls.target.set(cx,cy,cz);state.gcodeCamera.position.set(cx+size,cy+size*0.7,cz+size);state.gcodeControls.update()}
}

function loadGcodeFromText(text, fileName) {
  const parsed=parseGcode(text); if(!parsed.moves.length){$("#gcodeInfo").textContent="No moves";return}
  state.loadedGcode=text; state.loadedFileName=fileName;
  state.gcodeLines=parsed.moves; state.gcodeBounds=parsed.bounds;
  state.gcodeLayers=buildGcodeLayers(parsed.moves); state.gcodeMaxLayer=state.gcodeLayers.length-1;
  const b=parsed.bounds;
  $("#gcodeInfo").textContent=`${parsed.moves.length} moves, ${state.gcodeLayers.length} layers`;
  $("#gcodeFileName").textContent=fileName;
  $("#gcodePrintNow").disabled=false; $("#gcodeAddQueue").disabled=false;
  const slider=$("#gcodeLayerSlider"); slider.max=String(state.gcodeMaxLayer); slider.value=String(state.gcodeMaxLayer);
  if(!state.gcodeRenderer) initGcodeViewer();
  requestAnimationFrame(()=>{state.gcodeRenderer.setSize($("#gcode3dContainer").clientWidth||800,480);renderGcodeToLayer(state.gcodeMaxLayer)});
}
function loadGcodeFile(file) { const r=new FileReader(); r.onload=e=>loadGcodeFromText(e.target.result,file.name); r.readAsText(file); }

function reloadGcodeForSession(sessionId, onLoaded) {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".gcode,.g,.gc,.gco";
  input.addEventListener("change", (e) => {
    if (!e.target.files[0]) return;
    const session = state.queue.find(s => s.id === sessionId);
    if (!session) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      session.gcode = ev.target.result;
      session.totalLines = session.gcode.split("\n").length;
      session.updatedAt = Date.now();
      if (session.currentLine >= session.totalLines) session.currentLine = 0;
      saveQueue();
      renderPrintQueue();
      appendSerialOutput(`[Loaded "${session.fileName}" (${session.totalLines} lines)]\n`);
      if (onLoaded) onLoaded(session);
    };
    reader.onerror = () => appendSerialOutput("[Error reading file]\n");
    reader.readAsText(e.target.files[0]);
  });
  input.click();
}

// ======================== FEEDER UI ========================
function feederMoveSerial(id, mm) {
  if (mm > 0) sendSerialCommand(`M701 T${id} L${mm}`);
  else sendSerialCommand(`M702 T${id} L${Math.abs(mm)}`);
}
function feederMove(id, mm) {
  if (state.espConnected) { sendFeederHTTP(id, mm, 300); return; }
  if (state.serialConnected) { feederMoveSerial(id, mm); return; }
  setStatus("No ESP or Serial connection", "bad");
}

function renderFeederUI() {
  const grid = document.getElementById("feederGrid");
  if (!grid) return;
  grid.innerHTML = "";

  // Status bar
  const st = document.createElement("div");
  st.style.cssText = "display:flex;align-items:center;gap:12px;padding:8px 12px;margin:0 0 12px;border-radius:10px;background:var(--panel);border:1px solid var(--border)";
  const activeF = state.activeTool >= 0 ? state.feeders[state.activeTool] : state.feeders.find(f => f.active);
  st.innerHTML = `<span style="font-weight:700;font-size:13px">Active Tool:</span>
    <span style="font-size:18px;font-weight:900;color:var(--cyan)" id="activeToolDisplay">T${state.activeTool >= 0 ? state.activeTool : "?"}</span>
    <span style="color:var(--text)" id="activeToolName">${activeF ? escapeHtml(activeF.name) : "---"}</span>
    <span style="margin-left:auto;font-size:11px;color:var(--muted)">Serial: ${state.serialConnected ? "OK" : "OFF"} &middot; ESP: ${state.espConnected ? "OK" : "OFF"}</span>`;
  grid.appendChild(st);

  // 4 feeder cards
  for (const f of state.feeders) {
    const card = document.createElement("div");
    card.className = "feederCard" + (f.active ? " feederCard--active" : "");
    card.style.borderColor = f.color;

    // Header
    const hdr = document.createElement("div");
    hdr.className = "feederCard__header";
    const badge = document.createElement("span");
    badge.className = "feederCard__badge"; badge.style.background = f.color;
    badge.textContent = "F" + f.id;
    const title = document.createElement("span");
    title.className = "feederCard__title"; title.textContent = f.name;
    hdr.appendChild(badge); hdr.appendChild(title);
    if (f.active) { const tag = document.createElement("span"); tag.className = "feederCard__activeTag"; tag.textContent = "ACTIVE"; hdr.appendChild(tag); }
    if (state.activeTool === f.id) { const tag = document.createElement("span"); tag.className = "feederCard__activeTag"; tag.style.background = "var(--accent2)"; tag.textContent = "MARLIN"; hdr.appendChild(tag); }
    card.appendChild(hdr);

    // Body
    const body = document.createElement("div");
    body.className = "feederCard__body";

    function addLabel(text) { const l = document.createElement("label"); l.textContent = text; body.appendChild(l); }
    function addInput(cls, type, val, extra) {
      const inp = document.createElement("input");
      inp.className = "conn__input " + cls;
      inp.type = type || "text";
      if (extra) Object.assign(inp, extra);
      inp.value = val;
      inp.dataset.f = f.id;
      body.appendChild(inp);
      return inp;
    }

    addLabel("Material");
    addInput("feederMatName", "text", f.name);
    addLabel("Color");
    const colorInp = addInput("feederColorPicker", "color", f.color);

    // Extrusion label
    const extLabel = document.createElement("div");
    extLabel.style.cssText = "margin:6px 0 2px;font-size:11px;color:var(--muted)";
    extLabel.textContent = "Extrusion (mm):";
    body.appendChild(extLabel);

    // Params grid
    const grid2 = document.createElement("div");
    grid2.className = "feederParamsGrid";
    function addParam(label, cls, val, extra) {
      const l = document.createElement("label"); l.textContent = label; grid2.appendChild(l);
      const i = document.createElement("input");
      i.className = "conn__input " + cls; i.type = "number";
      if (extra) Object.assign(i, extra);
      i.value = val; i.dataset.f = f.id;
      grid2.appendChild(i);
      return i;
    }
    addParam("Purge", "feederPurgeMM", f.purge_mm, { min: 0, max: 500 });
    addParam("Load",  "feederLoadMM",  f.load_mm,  { min: 0, max: 500 });
    addParam("Unload","feederUnloadMM",f.unload_mm,{ min: 0, max: 500 });
    body.appendChild(grid2);

    // ZiMMU Advanced (details/summary)
    const det = document.createElement("details");
    det.className = "feederDetails";
    const sum = document.createElement("summary");
    sum.style.cssText = "font-size:11px;color:var(--muted);cursor:pointer";
    sum.textContent = "ZiMMU Advanced";
    det.appendChild(sum);
    const grid3 = document.createElement("div");
    grid3.className = "feederParamsGrid";
    grid3.style.marginTop = "6px";
    function addAdv(label, cls, val, extra) {
      const l = document.createElement("label"); l.textContent = label; grid3.appendChild(l);
      const i = document.createElement("input");
      i.className = "conn__input " + cls; i.type = "number";
      if (extra) Object.assign(i, extra);
      i.value = val; i.dataset.f = f.id;
      grid3.appendChild(i);
    }
    addAdv("Lag (mm)",       "feederLag",         f.lag_mm,        { min: 0, max: 50, step: 0.1 });
    addAdv("Residual (mm)",  "feederResidual",    f.residual_mm,   { min: 0, max: 50, step: 0.1 });
    addAdv("Transition (mm)","feederTransition",  f.transition_mm, { min: 0, max: 50, step: 0.1 });
    addAdv("Pressure",       "feederPressure",    f.pressure,      { min: 0.5, max: 2.0, step: 0.01 });
    det.appendChild(grid3);
    body.appendChild(det);

    // Action buttons
    const acts = document.createElement("div");
    acts.className = "feederCard__actions";
    function addBtn(text, cls) {
      const b = document.createElement("button");
      b.className = "btn btn--mini " + cls;
      b.textContent = text;
      b.dataset.f = f.id;
      acts.appendChild(b);
      return b;
    }
    addBtn("Select (T" + f.id + ")", "feederSelect");
    addBtn("Load",  "feederLoad");
    addBtn("Unload","feederUnload");
    addBtn("Purge", "feederPurge");
    body.appendChild(acts);

    card.appendChild(body);
    grid.appendChild(card);
  }

  // Wire events
  function fi(id, k, v) { const n = parseInt(v, 10); if (!isNaN(n) && n >= 0) state.feeders[id][k] = n; saveFeeders(); }
  function ff(id, k, v) { const n = parseFloat(v); if (!isNaN(n) && n >= 0) state.feeders[id][k] = n; saveFeeders(); }
  grid.querySelectorAll(".feederMatName").forEach(inp => inp.addEventListener("change", () => {
    const id = parseInt(inp.dataset.f, 10);
    state.feeders[id].name = inp.value || "Feeder " + id;
    saveFeeders(); renderFeederMinis();
  }));
  grid.querySelectorAll(".feederColorPicker").forEach(inp => inp.addEventListener("input", () => {
    const id = parseInt(inp.dataset.f, 10);
    state.feeders[id].color = inp.value;
    saveFeeders(); renderFeederMinis();
  }));
  grid.querySelectorAll(".feederPurgeMM").forEach(inp => inp.addEventListener("change", () => fi(parseInt(inp.dataset.f, 10), "purge_mm", inp.value)));
  grid.querySelectorAll(".feederLoadMM").forEach(inp => inp.addEventListener("change", () => fi(parseInt(inp.dataset.f, 10), "load_mm", inp.value)));
  grid.querySelectorAll(".feederUnloadMM").forEach(inp => inp.addEventListener("change", () => fi(parseInt(inp.dataset.f, 10), "unload_mm", inp.value)));
  grid.querySelectorAll(".feederLag").forEach(inp => inp.addEventListener("change", () => ff(parseInt(inp.dataset.f, 10), "lag_mm", inp.value)));
  grid.querySelectorAll(".feederResidual").forEach(inp => inp.addEventListener("change", () => ff(parseInt(inp.dataset.f, 10), "residual_mm", inp.value)));
  grid.querySelectorAll(".feederTransition").forEach(inp => inp.addEventListener("change", () => ff(parseInt(inp.dataset.f, 10), "transition_mm", inp.value)));
  grid.querySelectorAll(".feederPressure").forEach(inp => inp.addEventListener("change", () => ff(parseInt(inp.dataset.f, 10), "pressure", inp.value)));
  grid.querySelectorAll(".feederSelect").forEach(btn => btn.addEventListener("click", () => selectFeeder(parseInt(btn.dataset.f, 10))));
  function feederHoldStart(btn, id, mm) {
    btn._feederHold = true;
    btn.style.opacity = "0.6";
    feederMove(id, mm);
    btn._feederTimer = setInterval(() => { if (btn._feederHold) feederMove(id, mm); }, 500);
  }
  function feederHoldEnd(btn, id) {
    btn._feederHold = false;
    btn.style.opacity = "1";
    clearInterval(btn._feederTimer);
    feederAbort(id);
  }
  grid.querySelectorAll(".feederLoad").forEach(btn => {
    const id = parseInt(btn.dataset.f, 10);
    btn.addEventListener("mousedown", () => feederHoldStart(btn, id, state.feeders[id].load_mm));
    btn.addEventListener("mouseup", () => feederHoldEnd(btn, id));
    btn.addEventListener("mouseleave", () => feederHoldEnd(btn, id));
    btn.addEventListener("touchstart", (e) => { e.preventDefault(); feederHoldStart(btn, id, state.feeders[id].load_mm); });
    btn.addEventListener("touchend", (e) => feederHoldEnd(btn, id));
    btn.addEventListener("touchcancel", () => feederHoldEnd(btn, id));
  });
  grid.querySelectorAll(".feederUnload").forEach(btn => {
    const id = parseInt(btn.dataset.f, 10);
    btn.addEventListener("mousedown", () => feederHoldStart(btn, id, -state.feeders[id].unload_mm));
    btn.addEventListener("mouseup", () => feederHoldEnd(btn, id));
    btn.addEventListener("mouseleave", () => feederHoldEnd(btn, id));
    btn.addEventListener("touchstart", (e) => { e.preventDefault(); feederHoldStart(btn, id, -state.feeders[id].unload_mm); });
    btn.addEventListener("touchend", (e) => feederHoldEnd(btn, id));
    btn.addEventListener("touchcancel", () => feederHoldEnd(btn, id));
  });
  grid.querySelectorAll(".feederPurge").forEach(btn => {
    const id = parseInt(btn.dataset.f, 10);
    btn.addEventListener("mousedown", () => feederHoldStart(btn, id, state.feeders[id].purge_mm));
    btn.addEventListener("mouseup", () => feederHoldEnd(btn, id));
    btn.addEventListener("mouseleave", () => feederHoldEnd(btn, id));
    btn.addEventListener("touchstart", (e) => { e.preventDefault(); feederHoldStart(btn, id, state.feeders[id].purge_mm); });
    btn.addEventListener("touchend", (e) => feederHoldEnd(btn, id));
    btn.addEventListener("touchcancel", () => feederHoldEnd(btn, id));
  });

  renderFeederMinis();
}

function selectFeeder(id) {
  if (id < 0 || id > 3) return;
  state.feeders.forEach(f => f.active = (f.id === id));
  state.activeFeeder = id;
  saveFeeders();
  renderFeederUI();
  setStatus(`Feeder ${id} selected`, "ok");
  if (state.serialConnected) sendSerialCommand(`T${id}`);
}

function renderFeederMinis() {
  const c = document.getElementById("feederMinis");
  if (!c) return;
  c.innerHTML = "";
  for (const f of state.feeders) {
    const dot = document.createElement("span");
    dot.className = `feederMini ${f.active ? "feederMini--active" : ""}`;
    dot.style.setProperty("--fcolor", f.color);
    dot.title = `${f.name} (F${f.id})` + (state.activeTool === f.id ? " [Marlin active]" : "");
    dot.textContent = f.name.substring(0, 4);
    dot.addEventListener("click", () => selectFeeder(f.id));
    c.appendChild(dot);
  }
}

function generateSampleGcode() {
  let g="; ZioUnified sample multi-extruder\nG21\nG90\nG28\n"; const layers=5;
  for(let l=0;l<layers;l++){const z=l*2+0.2;for(let e=0;e<4;e++){g+=`\nT${e}\nG0 Z${z}\n`;const cx=20+e*30+l*2,cy=20+l*8,sz=15;g+=`G0 X${cx} Y${cy}\nG1 X${cx+sz} Y${cy} E5\nG1 X${cx+sz} Y${cy+sz} E5\nG1 X${cx} Y${cy+sz} E5\nG1 X${cx} Y${cy} E5\n`}}
  return g+"\nG28 X0 Y0\nM84\n";
}

// Global error handler for debugging
window.onerror = function(msg, url, line) { alert("JS Error: " + msg + " at line " + line); };
window.addEventListener("unhandledrejection", function(e) { alert("Promise Error: " + e.reason); });

// ======================== INIT ========================
async function init() {
  // View buttons
  $$("[data-view]").forEach(b=>b.addEventListener("click",()=>showView(b.getAttribute("data-view"))));

  // ESP
  $("#connect").addEventListener("click",connectEsp); $("#ip").value=state.ip; updateUrls(); showView(state.view); if(state.ip) connectEsp();
  $("#streamReconnect").addEventListener("click",()=>{const b=baseUrl();if(b)$("#stream").src=`${b}:81/stream`});

  // Quick Cmd
  function qc(cmd){if(state.serialConnected)sendSerialCommand(cmd);else setStatus("No serial","bad")}
  $("#quickPause").addEventListener("click",()=>qc("M25"));$("#quickResume").addEventListener("click",()=>qc("M24"));$("#quickHome").addEventListener("click",()=>qc("G28"));$("#quickStatus").addEventListener("click",()=>qc("M105"));$("#quickSdStatus").addEventListener("click",()=>qc("M27"));
  $("#printerPause").addEventListener("click",()=>qc("M25"));$("#printerResume").addEventListener("click",()=>qc("M24"));$("#printerHome").addEventListener("click",()=>qc("G28"));$("#printerStatus").addEventListener("click",()=>qc("M105"));$("#printerSdStatus").addEventListener("click",()=>qc("M27"));
  // SD Card
  $("#sdListBtn").addEventListener("click",listSdFiles);
  $("#sdPrintBtn").addEventListener("click",printSdFile);
  $("#sdStopBtn").addEventListener("click",stopSdPrint);

  // Video (SD recording not available on ESP32-S3 feeder hub - disabled)
  $("#vidRecStart").disabled=true; $("#vidRecStop").disabled=true;
  $("#vidRecList").disabled=true; $("#vidRecDownload").disabled=true;

  // Serial — attach handlers (backend detected on first Scan)
  $("#serialConnect").addEventListener("click",connectSerial);
  $("#serialDisconnect").addEventListener("click",disconnectSerial);
  $("#serialSend").addEventListener("click",()=>{const i=$("#serialInput"),cmd=i.value.trim();if(!cmd)return;sendSerialCommand(cmd);i.value=""});
  $("#serialInput").addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();$("#serialSend").click()}});
  $("#serialScanBtn").addEventListener("click",scanSerialPort);
  // Auto-scan on first visit to serial view
  if (!_serialBackend && navigator.serial) {
    _serialBackend = "web";
    navigator.serial.addEventListener("connect",listSerialPorts);
    navigator.serial.addEventListener("disconnect",listSerialPorts);
  }

  // Profiles
  populateProfileSelect();
  applyProfileToSerialUI();
  document.getElementById("profileSelect")?.addEventListener("change", function() {
    state.activeProfileId = this.value;
    saveProfiles();
    applyProfileToSerialUI();
    setStatus("Profile: " + getActiveProfile().name, "ok");
  });
  // Auto-save profile fields on input/change
  ["bedX","bedY","bedZ","profilePort","serialBaudTop"].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    const ev = id === "serialBaudTop" ? "change" : "input";
    el.addEventListener(ev, function() {
      const p = getActiveProfile();
      if (id === "bedX") p.bedX = parseFloat(this.value) || p.bedX;
      else if (id === "bedY") p.bedY = parseFloat(this.value) || p.bedY;
      else if (id === "bedZ") p.maxZ = parseFloat(this.value) || p.maxZ;
      else if (id === "profilePort") p.port = this.value || p.port;
      else if (id === "serialBaudTop") p.baud = parseInt(this.value, 10) || p.baud;
      saveProfiles();
      populateProfileSelect();
      applyProfileToSerialUI();
      document.getElementById("profileStatus").textContent = "auto-saved";
    });
  });
  // Refresh port list from Web Serial API
  if (navigator.serial) {
    navigator.serial.getPorts().then(ports => {
      if (ports.length > 0) {
        const labels = ports.map(p => { const i = p.getInfo(); return "USB " + i.usbVendorId?.toString(16) + ":" + i.usbProductId?.toString(16); }).join(", ");
        document.getElementById("serialProfileInfo")?.setAttribute("title", "Detected: " + labels);
      }
    });
  }

  // 3D Viewer
  $("#gcodeFileInput").addEventListener("change",e=>{if(e.target.files[0])loadGcodeFile(e.target.files[0])});
  $("#gcodeLoadSample").addEventListener("click",()=>loadGcodeFromText(generateSampleGcode(),"sample.gcode"));
  $("#gcodeLayerSlider").addEventListener("input",e=>renderGcodeToLayer(parseInt(e.target.value,10)));
  $("#gcodePrintNow").addEventListener("click",()=>{
    if(!state.loadedGcode){setStatus("Load a file first","bad");return}
    if(!state.serialConnected){setStatus("Connect serial first","bad");return}
    const s=addPrintToQueue(state.loadedFileName,state.loadedGcode);
    startPrint(s.id);
    showView("printq");
  });
  $("#gcodeAddQueue").addEventListener("click",()=>{
    if(!state.loadedGcode){setStatus("Load a file first","bad");return}
    addPrintToQueue(state.loadedFileName,state.loadedGcode);
    setStatus("Added to queue","ok");
  });

  // Feeder
  try { renderFeederUI(); } catch(e) {
    const g = document.getElementById("feederGrid");
    if (g) g.innerHTML = `<div class="muted" style="padding:20px;text-align:center">Error rendering feeders: ${escapeHtml(e.message)}</div>`;
  }
  $("#feederReport").addEventListener("click",async()=>{const r=await espFetch("/status");if(r&&r.ok)setStatus(r.text,"ok");else setStatus("ESP offline","bad")});
  $("#feederSerialCmd").addEventListener("click",()=>showView("serial"));
  $("#feederRefresh").addEventListener("click",renderFeederUI);

  // Print Queue
  await loadQueue();
  renderPrintQueue();
  updatePrintMini();
  $("#printQueueClear").addEventListener("click",clearCompleted);
  $("#printQueueClearAll").addEventListener("click",clearAllQueue);

  // Update print mini periodically
  setInterval(updatePrintMini, 2000);
}

document.addEventListener("DOMContentLoaded", init);
