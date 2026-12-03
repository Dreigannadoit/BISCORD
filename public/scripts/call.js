// ==========================================
// Property of (c) Drei Abmab || R.A BAMBA
// ==========================================

// BISCORD voice and video calls (WebRTC). Loaded by chat.html after chat.js, so it can use chat.js's helpers
// (sendPacket, myId, mySecret, makeAvatar, ...).
//
// How a call works
//   - "Voice channels" sit under the text channels. Opening one shows its stage; "Join Voice" joins it.
//   - Audio and video go straight from browser to browser (one RTCPeerConnection per other person: a mesh, so
//     a channel holds at most 8 people). The server (app.bzg) only says who is in the channel and passes the
//     connection notes along (SDP offers / answers and ICE candidates) in VCSIG packets.
//   - The person who joins last sends an offer to everybody already there; they answer.
//   - A connection note is cut into small pieces (SIG_CHUNK characters) so it fits the same packet sizes the
//     rest of the app uses, and put back together here.
// The packets are described at the top of app.bzg (VOICE / VIDEO CALLS).

const VOICE_ROOMS = [      // keep in sync with VOICE_ROOMS in app.bzg
    { id: "lounge", name: "Lounge", topic: "Hop in and hang out" },
    { id: "newshall", name: "News Hall", topic: "Catch up on the news together" },
];
const VOICE_MAX = 8;
const ICE_SERVERS = [{ urls: "stun:stun.l.google.com:19302" }];   // STUN only: add a TURN server here if some people can't connect
const SIG_CHUNK = 1000;           // characters of a connection note per packet
const SIG_KEEP_MS = 15000;        // give up on a half-received note after this long
const JOIN_WAIT_MS = 6000;        // how long we wait for the server to say "you're in"
const SPEAK_LEVEL = 12;           // how loud (0..128) counts as talking
const SPEAK_HOLD_MS = 350;        // keep the "talking" ring a moment after the last sound
const SPEAK_POLL_MS = 100;

const ICONS = {
    mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0"/><path d="M12 18v3"/>',
    micOff: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0"/><path d="M12 18v3"/><path d="M4 4l16 16"/>',
    cam: '<rect x="3" y="6" width="12" height="12" rx="3"/><path d="M15 10l6-3v10l-6-3z"/>',
    camOff: '<rect x="3" y="6" width="12" height="12" rx="3"/><path d="M15 10l6-3v10l-6-3z"/><path d="M4 4l16 16"/>',
    deaf: '<path d="M4 15v-3a8 8 0 0 1 16 0v3"/><rect x="3" y="14" width="4" height="7" rx="1.5"/><rect x="17" y="14" width="4" height="7" rx="1.5"/>',
    deafOff: '<path d="M4 15v-3a8 8 0 0 1 16 0v3"/><rect x="3" y="14" width="4" height="7" rx="1.5"/><rect x="17" y="14" width="4" height="7" rx="1.5"/><path d="M4 4l16 16"/>',
    leave: '<path d="M3 14c5-5 13-5 18 0l-2.5 3.2-3.5-1.7v-2.6a9 9 0 0 0-6 0v2.6l-3.5 1.7z"/>',
    speaker: '<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16.5 9a4 4 0 0 1 0 6"/><path d="M19 6.5a8 8 0 0 1 0 11"/>',
};
function svg(name, size) {
    const s = size || 20;
    return '<svg viewBox="0 0 24 24" width="' + s + '" height="' + s + '" fill="none" stroke="currentColor" stroke-width="2.6" ' +
        'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICONS[name] + "</svg>";
}

const vEl = {
    list: $("voiceList"), dock: $("callDock"), dockRoom: $("dockRoom"), dockState: $("dockState"),
    dockMic: $("dockMic"), dockCam: $("dockCam"), dockLeave: $("dockLeave"),
    stage: $("callStage"), grid: $("callGrid"), empty: $("callEmpty"), emptyText: $("callEmptyText"),
    join: $("callJoin"), leave: $("callLeave"), mic: $("micToggle"), cam: $("camToggle"), deaf: $("deafToggle"),
    status: $("callStatus"), error: $("callError"), audio: $("callAudio"),
    main: document.querySelector(".main"), vhash: document.querySelector(".chanbar .vhash"),
};

if (vEl.vhash) vEl.vhash.innerHTML = svg("speaker", 26);

// ---------- state ----------
const rooms = new Map();                 // room id -> Map(tab id -> { id, name, flags, pic })   who is where (everybody's calls)
VOICE_ROOMS.forEach((r) => rooms.set(r.id, new Map()));
let viewRoom = "";                       // the voice channel whose stage is on screen ("" = the text chat is showing)
let savedScroll = 0;                     // where the text log was scrolled to, put back when the stage closes
let listBuf = null;                      // VCP rows arriving from the server
const tiles = new Map();                 // tab id -> tile on the stage

const call = {
    room: "",             // the channel we are connected to ("" = not in a call)
    busy: false,          // true while joining (getting the camera / waiting for the server)
    gen: 0,               // bumped on every join / leave, so slow async work from an old call can tell it is stale
    stream: null,         // our own MediaStream (microphone and / or camera; may be empty = listen only)
    peers: new Map(),     // tab id -> { id, name, pc, stream, cand: [], audio }
    want: { mic: true, cam: false },   // what the buttons say before we are in a call
    deaf: false,
    note: "",             // a message to show with the status (for example "No camera found")
    joinTimer: null,
    queue: Promise.resolve(),          // connection notes are handled one at a time, in order
};

const roomInfo = (id) => VOICE_ROOMS.find((r) => r.id === id);
const FLAGS_RE = /^[01]{3}$/;
const reasonOf = (err) => (err && err.name === "NotAllowedError" ? "permission was refused" : err && err.name === "NotFoundError" ? "no device found" : err && err.message ? err.message : "unknown error");

// An OAuth picture is only ever shown if it comes from Google's or GitHub's own picture hosts.
function validPic(url) {
    try {
        const u = new URL(url);
        const h = u.hostname.toLowerCase();
        if (u.protocol === "https:" && (h === "avatars.githubusercontent.com" || h.endsWith(".googleusercontent.com"))) return u.href;
    } catch (err) { /* not a URL */ }
    return "";
}

// ---------- the little pieces of UI ----------
// An avatar like everywhere else in BISCORD (profile picture or coloured initial). Somebody who signed in with Google
// or GitHub and has not uploaded a picture of their own shows that picture instead.
function voiceAvatar(p) {
    const a = makeAvatar(p.name);
    if (p.pic && !a.classList.contains("has-photo")) {
        const img = document.createElement("img");
        img.className = "avatar-img";
        img.alt = "";
        img.referrerPolicy = "no-referrer";
        img.addEventListener("error", () => img.remove());
        img.src = p.pic;
        a.append(img);
    }
    return a;
}

function setIcon(btn, name, size) { btn.innerHTML = svg(name, size || 22); }

function setError(text) {
    vEl.error.textContent = text || "";
    vEl.error.hidden = !text;
}

function setPresence(room, tab, name, flags, pic) {
    const map = rooms.get(room);
    if (!map) return;
    map.set(tab, { id: tab, name, flags: FLAGS_RE.test(flags) ? flags : "000", pic: validPic(pic) });
}

function dropPresence(tab) { rooms.forEach((map) => map.delete(tab)); }

// ---------- what the buttons currently stand for ----------
function liveFlags() {
    if (call.room && call.stream) {
        const a = call.stream.getAudioTracks()[0], v = call.stream.getVideoTracks()[0];
        return { mic: !!(a && a.enabled && a.readyState === "live"), cam: !!(v && v.readyState === "live"), deaf: call.deaf };
    }
    return { mic: call.want.mic, cam: call.want.cam, deaf: call.deaf };
}
function flagsString() {
    const f = liveFlags();
    return (f.mic ? "1" : "0") + (f.cam ? "1" : "0") + (f.deaf ? "1" : "0");
}

// ---------- drawing ----------
function renderAll() {
    renderVoiceList();
    renderStage();
    updateButtons();
    renderDock();
}

function memberRow(p) {
    const li = document.createElement("li");
    li.className = "vc-member";
    li.dataset.tab = p.id;
    li.append(voiceAvatar(p));
    const nm = document.createElement("span");
    nm.className = "vc-name";
    nm.textContent = p.name;
    li.append(nm);
    const f = p.flags;
    if (f[0] === "0") { const i = document.createElement("span"); i.className = "vc-ico off"; i.innerHTML = svg("micOff", 14); i.title = "Muted"; li.append(i); }
    if (f[2] === "1") { const i = document.createElement("span"); i.className = "vc-ico off"; i.innerHTML = svg("deafOff", 14); i.title = "Deafened"; li.append(i); }
    if (f[1] === "1") { const i = document.createElement("span"); i.className = "vc-ico"; i.innerHTML = svg("cam", 14); i.title = "Camera on"; li.append(i); }
    if (p.id === myId) li.classList.add("me");
    return li;
}

function renderVoiceList() {
    vEl.list.replaceChildren();
    VOICE_ROOMS.forEach((r) => {
        const members = rooms.get(r.id);
        const li = document.createElement("li");
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "channel vchannel";
        btn.dataset.room = r.id;
        btn.classList.toggle("active", viewRoom === r.id);
        btn.classList.toggle("live", call.room === r.id);
        const ico = document.createElement("span");
        ico.className = "vicon";
        ico.innerHTML = svg("speaker", 18);
        const name = document.createElement("span");
        name.className = "cname";
        name.textContent = r.name;
        const count = document.createElement("span");
        count.className = "vcount";
        count.textContent = members.size ? members.size + "/" + VOICE_MAX : "";
        btn.append(ico, name, count);
        btn.setAttribute("aria-label", "Voice channel " + r.name + (members.size ? ", " + members.size + " in the call" : ", empty"));
        if (viewRoom === r.id) btn.setAttribute("aria-current", "page");
        btn.addEventListener("click", () => openVoiceStage(r.id));
        li.append(btn);
        if (members.size) {
            const ul = document.createElement("ul");
            ul.className = "vc-members";
            members.forEach((p) => ul.append(memberRow(p)));
            li.append(ul);
        }
        vEl.list.append(li);
    });
    restoreSpeaking();
}

function statusText() {
    const info = roomInfo(call.room || viewRoom);
    if (call.busy) return "Connecting...";
    if (call.room) {
        let t = "Connected to " + roomInfo(call.room).name + ". " + rooms.get(call.room).size + " in the call.";
        const bad = Array.from(call.peers.values()).filter((p) => p.pc && p.pc.connectionState === "failed").map((p) => p.name);
        if (bad.length) t += " Couldn't reach " + bad.join(", ") + " (a TURN server may be needed).";
        return (call.note ? call.note + " " : "") + t;
    }
    if (!info) return "";
    const n = rooms.get(info.id).size;
    return (call.note ? call.note + " " : "") + (n ? n + " in this channel. Join Voice to talk." : "Nobody is here yet. Be the first!");
}

function tileFlagsIcons(t, p) {
    t.badges.replaceChildren();
    if (p.flags[0] === "0") { const i = document.createElement("span"); i.className = "vtile-ico"; i.innerHTML = svg("micOff", 16); i.title = "Muted"; t.badges.append(i); }
    if (p.flags[2] === "1") { const i = document.createElement("span"); i.className = "vtile-ico"; i.innerHTML = svg("deafOff", 16); i.title = "Deafened"; t.badges.append(i); }
}

function makeTile(p) {
    const el = document.createElement("figure");
    el.className = "vtile";
    el.dataset.tab = p.id;
    const video = document.createElement("video");
    video.autoplay = true;
    video.playsInline = true;
    video.muted = true;                    // the sound comes from the <audio> element of each person (see getPeer)
    const face = document.createElement("div");
    face.className = "vtile-face";
    const cap = document.createElement("figcaption");
    cap.className = "vtile-name";
    const badges = document.createElement("span");
    badges.className = "vtile-badges";
    const nm = document.createElement("span");
    nm.className = "vtile-who";
    cap.append(badges, nm);
    el.append(video, face, cap);
    vEl.grid.append(el);
    const t = { id: p.id, el, video, face, nm, badges, avatarKey: "" };
    tiles.set(p.id, t);
    return t;
}

function attachTileMedia(t) {
    let s = null;
    if (t.id === myId) s = call.room === viewRoom ? call.stream : null;
    else { const peer = call.peers.get(t.id); s = peer ? peer.stream : null; }
    if (t.video.srcObject !== s) t.video.srcObject = s;
}

function renderStage() {
    const info = roomInfo(viewRoom);
    if (!info) return;
    const members = Array.from(rooms.get(viewRoom).values());
    chanNameEl.textContent = info.name;
    chanTopicEl.textContent = info.topic + " \u00B7 " + members.length + "/" + VOICE_MAX;
    const joinedHere = call.room === viewRoom;
    const keep = new Set();
    members.forEach((p) => {
        keep.add(p.id);
        const t = tiles.get(p.id) || makeTile(p);
        const key = p.name + "|" + p.pic;
        if (t.avatarKey !== key) { t.face.replaceChildren(voiceAvatar(p)); t.avatarKey = key; }
        t.nm.textContent = p.name;
        const me = p.id === myId;
        if (me) t.nm.textContent = p.name + " (you)";
        t.el.classList.toggle("me", me);
        t.el.classList.toggle("cam-on", p.flags[1] === "1" && joinedHere);
        t.el.classList.toggle("muted", p.flags[0] === "0");
        t.el.classList.toggle("away", !joinedHere);
        tileFlagsIcons(t, p);
        attachTileMedia(t);
    });
    tiles.forEach((t, id) => { if (!keep.has(id)) { t.video.srcObject = null; t.el.remove(); tiles.delete(id); } });
    const me = tiles.get(myId);
    if (me && vEl.grid.firstChild !== me.el) vEl.grid.prepend(me.el);     // you first
    vEl.grid.dataset.count = String(Math.min(members.length, VOICE_MAX));
    vEl.empty.hidden = members.length > 0;
    vEl.emptyText.textContent = "Nobody is here yet. Be the first to hop in!";
    vEl.status.textContent = statusText();
    restoreSpeaking();
}

function updateButtons() {
    const f = liveFlags();
    const inCall = !!call.room;
    const online = joined && state === "online";
    const here = inCall && call.room === viewRoom;
    vEl.join.hidden = here;
    vEl.join.textContent = call.busy ? "Connecting..." : inCall ? "Move here" : "Join Voice";
    vEl.join.disabled = call.busy || !online || !viewRoom;
    vEl.leave.hidden = !inCall;
    const paint = (btn, on, onIcon, offIcon, onTip, offTip) => {
        setIcon(btn, on ? onIcon : offIcon);
        btn.classList.toggle("off", !on);
        btn.setAttribute("aria-pressed", String(on));
        btn.title = on ? onTip : offTip;
        btn.setAttribute("aria-label", on ? onTip : offTip);
        btn.disabled = call.busy;
    };
    paint(vEl.mic, f.mic, "mic", "micOff", "Mute microphone", "Turn on microphone");
    paint(vEl.cam, f.cam, "cam", "camOff", "Turn off camera", "Turn on camera");
    paint(vEl.deaf, !f.deaf, "deaf", "deafOff", "Deafen (stop hearing everyone)", "Undeafen");
    paint(vEl.dockMic, f.mic, "mic", "micOff", "Mute microphone", "Turn on microphone");
    paint(vEl.dockCam, f.cam, "cam", "camOff", "Turn off camera", "Turn on camera");
    setIcon(vEl.leave, "leave");
    vEl.leave.title = "Leave the call";
    setIcon(vEl.dockLeave, "leave", 20);
    vEl.status.textContent = statusText();
}
function updateVoiceButtons() { updateButtons(); }

function renderDock() {
    const on = !!call.room || call.busy;
    vEl.dock.hidden = !on;
    if (!on) return;
    const info = roomInfo(call.room || call.pendingRoom);
    vEl.dockRoom.textContent = info ? info.name : "Voice";
    vEl.dockState.textContent = call.busy ? "Connecting..." : "Connected";
    vEl.dock.classList.toggle("connecting", call.busy);
}

// ---------- opening and closing the stage ----------
function openVoiceStage(room) {
    if (!roomInfo(room)) return;
    if (typeof stopTyping === "function") stopTyping();
    if (!viewRoom) savedScroll = logEl.scrollTop;
    viewRoom = room;
    $("chatScreen").classList.add("in-voice");
    vEl.main.classList.add("in-call");
    setError("");
    closeDrawers();
    renderAll();
}

function closeVoiceStage() {
    if (!viewRoom) return;
    viewRoom = "";
    $("chatScreen").classList.remove("in-voice");
    vEl.main.classList.remove("in-call");
    tiles.forEach((t) => { t.video.srcObject = null; t.el.remove(); });
    tiles.clear();
    renderChannelHeader();
    renderAll();
    logEl.scrollTop = savedScroll;
}

// ---------- talking indicator (a ring around whoever is speaking) ----------
let audioCtx = null;
const meters = new Map();       // tab id -> { source, analyser, data, until, on }
let meterTimer = null;

function ensureAudioContext() {
    if (!audioCtx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (AC) { try { audioCtx = new AC(); } catch (err) { audioCtx = null; } }
    }
    if (audioCtx && audioCtx.state === "suspended") audioCtx.resume().catch(() => { });
}

function removeMeter(id) {
    const m = meters.get(id);
    if (!m) return;
    try { m.source.disconnect(); } catch (err) { /* already gone */ }
    meters.delete(id);
    markSpeaking(id, false);
}

function addMeter(id, stream) {
    removeMeter(id);
    if (!audioCtx || stream.getAudioTracks().length === 0) return;
    try {
        const source = audioCtx.createMediaStreamSource(stream);
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 512;
        source.connect(analyser);               // not to the speakers: the <audio> element already plays it
        meters.set(id, { source, analyser, data: new Uint8Array(analyser.fftSize), until: 0, on: false });
    } catch (err) { /* no ring for this person: not important */ }
    if (!meterTimer) meterTimer = setInterval(pollMeters, SPEAK_POLL_MS);
}

function pollMeters() {
    const now = Date.now();
    meters.forEach((m, id) => {
        m.analyser.getByteTimeDomainData(m.data);
        let peak = 0;
        for (let i = 0; i < m.data.length; i++) peak = Math.max(peak, Math.abs(m.data[i] - 128));
        if (peak > SPEAK_LEVEL) m.until = now + SPEAK_HOLD_MS;
        const on = now < m.until;
        if (on !== m.on) { m.on = on; markSpeaking(id, on); }
    });
}

function markSpeaking(id, on) {
    const t = tiles.get(id);
    if (t) t.el.classList.toggle("speaking", on);
    const row = vEl.list.querySelector('.vc-member[data-tab="' + id + '"]');
    if (row) row.classList.toggle("speaking", on);
}
function restoreSpeaking() { meters.forEach((m, id) => { if (m.on) markSpeaking(id, true); }); }

function stopMeters() {
    clearInterval(meterTimer);
    meterTimer = null;
    Array.from(meters.keys()).forEach(removeMeter);
}

// ---------- microphone and camera ----------
function stopStream(s) { if (s) s.getTracks().forEach((t) => t.stop()); }

// Asks for what the buttons say. If that fails, tries the microphone alone, and if that fails too we join listen-only.
async function acquireMedia() {
    const want = call.want;
    if (!want.mic && !want.cam) return new MediaStream();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        want.mic = false; want.cam = false;
        call.note = "This page can't use the camera or microphone (it needs https). You joined listen-only.";
        return new MediaStream();
    }
    try {
        return await navigator.mediaDevices.getUserMedia({ audio: want.mic, video: want.cam });
    } catch (err) {
        if (want.mic && want.cam) {
            try {
                const s = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
                want.cam = false;
                call.note = "Couldn't use the camera (" + reasonOf(err) + "). You joined with your microphone only.";
                return s;
            } catch (err2) { /* fall through */ }
        }
        want.mic = false; want.cam = false;
        call.note = "Couldn't use your microphone or camera (" + reasonOf(err) + "). You joined listen-only.";
        return new MediaStream();
    }
}

// Puts a new track (or null = nothing) on every connection without renegotiating: each connection was set up
// with a send/receive slot for audio and one for video, so we only swap what goes through the slot.
async function swapTrack(kind, track) {
    for (const peer of call.peers.values()) {
        if (!peer.pc) continue;
        const slot = peer.pc.getTransceivers().find((t) => t.receiver.track && t.receiver.track.kind === kind);
        if (slot) { try { await slot.sender.replaceTrack(track); } catch (err) { console.error("replaceTrack:", err); } }
    }
}

function sendState() {
    const f = flagsString();
    if (call.room) {
        const me = rooms.get(call.room).get(myId);
        if (me) me.flags = f;
        sendPacket("VCSTATE", myId, "", mySecret + "|" + f);
    }
}

async function toggleMic() {
    if (call.busy) return;
    if (!call.room) { call.want.mic = !call.want.mic; updateButtons(); return; }
    const gen = call.gen;
    let track = call.stream.getAudioTracks()[0];
    if (track && track.readyState === "live") {
        track.enabled = !track.enabled;
    } else {
        try {      // no microphone yet (we joined listen-only): ask for it now
            const s = await navigator.mediaDevices.getUserMedia({ audio: true });
            if (gen !== call.gen) { stopStream(s); return; }
            track = s.getAudioTracks()[0];
            call.stream.addTrack(track);
            await swapTrack("audio", track);
            addMeter(myId, call.stream);
        } catch (err) { setError("Couldn't use the microphone: " + reasonOf(err)); return; }
    }
    setError("");
    sendState();
    renderAll();
}

async function toggleCam() {
    if (call.busy) return;
    if (!call.room) { call.want.cam = !call.want.cam; updateButtons(); return; }
    const gen = call.gen;
    const track = call.stream.getVideoTracks()[0];
    if (track && track.readyState === "live") {
        call.stream.removeTrack(track);      // really stop it, so the camera light goes out
        track.stop();
        await swapTrack("video", null);
    } else {
        try {
            const s = await navigator.mediaDevices.getUserMedia({ video: true });
            if (gen !== call.gen) { stopStream(s); return; }
            const fresh = s.getVideoTracks()[0];
            call.stream.addTrack(fresh);
            await swapTrack("video", fresh);
        } catch (err) { setError("Couldn't use the camera: " + reasonOf(err)); return; }
    }
    setError("");
    sendState();
    renderAll();
}

function toggleDeaf() {
    call.deaf = !call.deaf;
    call.peers.forEach((p) => { p.audio.muted = call.deaf; });
    sendState();
    renderAll();
}

// ---------- connection notes (SDP / ICE) ----------
function sendSignal(target, data) {
    const text = JSON.stringify(data);
    const msgId = Math.random().toString(36).slice(2, 8);
    const total = Math.ceil(text.length / SIG_CHUNK);
    for (let i = 0; i < total; i++) {
        const chunk = text.slice(i * SIG_CHUNK, (i + 1) * SIG_CHUNK);
        if (!sendPacket("VCSIG", myId, "", mySecret + "|" + target + "|" + msgId + "|" + i + "|" + total + "|" + chunk)) return false;
    }
    return true;
}

const sigBuf = new Map();       // "fromTab|msgId" -> pieces received so far

function onSignalPacket(m) {
    if (!call.room || m.id === myId) return;
    const f = takeFields(m.payload, 3);           // msgId, i, n, chunk
    const total = Number(f[2]), idx = Number(f[1]);
    if (!/^[a-z0-9]{1,12}$/.test(f[0]) || !(total >= 1 && total <= 60) || !(idx >= 0 && idx < total) || idx !== Math.floor(idx)) return;
    const key = m.id + "|" + f[0];
    let b = sigBuf.get(key);
    if (!b) {
        b = { parts: new Array(total), got: 0, total };
        sigBuf.set(key, b);
        setTimeout(() => sigBuf.delete(key), SIG_KEEP_MS);
    }
    if (b.total !== total || b.parts[idx] !== undefined) return;
    b.parts[idx] = f[3];
    b.got++;
    if (b.got < b.total) return;
    sigBuf.delete(key);
    let data = null;
    try { data = JSON.parse(b.parts.join("")); } catch (err) { return; }
    if (!data || typeof data !== "object") return;
    const gen = call.gen;
    enqueue(() => handleSignal(m.id, m.name, data, gen));
}

function enqueue(job) {
    call.queue = call.queue.then(job).catch((err) => {
        console.error("Call signaling error:", err);
        logLine("System", "Call signaling error: " + (err && err.message ? err.message : err));
    });
}

// ---------- one connection per other person ----------
const pendingPlay = new Set();
function playAudio(el) {
    const p = el.play();
    if (p && p.catch) p.catch(() => {
        pendingPlay.add(el);
        call.note = "Your browser is holding back the sound. Click anywhere on the page to hear everyone.";
        renderAll();
    });
}
document.addEventListener("click", () => {
    if (!pendingPlay.size) return;
    pendingPlay.forEach((el) => el.play().catch(() => { }));
    pendingPlay.clear();
    if (call.note.indexOf("holding back the sound") >= 0) { call.note = ""; renderAll(); }
}, true);

function getPeer(id, name) {
    let peer = call.peers.get(id);
    if (!peer) {
        const audio = document.createElement("audio");
        audio.autoplay = true;
        audio.muted = call.deaf;
        vEl.audio.append(audio);
        peer = { id, name, pc: null, stream: new MediaStream(), cand: [], audio };
        call.peers.set(id, peer);
    }
    return peer;
}

function closePeer(peer) {
    if (peer.pc) { peer.pc.onicecandidate = peer.pc.ontrack = peer.pc.onconnectionstatechange = null; try { peer.pc.close(); } catch (err) { } }
    peer.pc = null;
    peer.audio.srcObject = null;
    peer.audio.remove();
    pendingPlay.delete(peer.audio);
    removeMeter(peer.id);
}

function removePeer(id) {
    const peer = call.peers.get(id);
    if (!peer) return;
    closePeer(peer);
    call.peers.delete(id);
}

function createPeerConnection(peer, answering, gen) {
    if (peer.pc) { peer.pc.onicecandidate = peer.pc.ontrack = peer.pc.onconnectionstatechange = null; try { peer.pc.close(); } catch (err) { } }
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    const incoming = new MediaStream();
    peer.pc = pc;
    peer.stream = incoming;
    peer.audio.srcObject = incoming;       // (peer.cand is kept: candidates can arrive before the offer does)
    const tile = tiles.get(peer.id);
    if (tile) attachTileMedia(tile);
    if (!answering) {
        // One slot for audio and one for video, always, so a camera or microphone can be added later without renegotiating.
        for (const kind of ["audio", "video"]) {
            const track = call.stream.getTracks().find((t) => t.kind === kind);
            pc.addTransceiver(track || kind, { direction: "sendrecv", streams: [call.stream] });
        }
    }
    pc.onicecandidate = (e) => {
        if (peer.pc === pc && gen === call.gen && e.candidate) sendSignal(peer.id, { type: "candidate", candidate: e.candidate });
    };
    pc.ontrack = (e) => {
        if (peer.pc !== pc) return;
        incoming.addTrack(e.track);
        if (e.track.kind === "audio") { playAudio(peer.audio); addMeter(peer.id, incoming); }
        const t = tiles.get(peer.id);
        if (t) attachTileMedia(t);
    };
    pc.onconnectionstatechange = () => {
        if (peer.pc !== pc) return;
        logLine("System", "Call with " + peer.name + ": " + pc.connectionState);
        vEl.status.textContent = statusText();
    };
    return pc;
}

async function addQueuedCandidates(peer, pc) {
    const list = peer.cand;
    peer.cand = [];
    for (const c of list) { try { await pc.addIceCandidate(c); } catch (err) { /* a late candidate for an old connection */ } }
}

// We are the newcomer: offer to someone who was already in the channel.
async function offerTo(id, name, gen) {
    if (gen !== call.gen) return;
    const peer = getPeer(id, name);
    const pc = createPeerConnection(peer, false, gen);
    const offer = await pc.createOffer();
    if (gen !== call.gen || peer.pc !== pc) return;
    await pc.setLocalDescription(offer);
    if (gen === call.gen && peer.pc === pc) sendSignal(id, { type: "offer", description: pc.localDescription });
}

async function handleSignal(fromId, fromName, data, gen) {
    if (gen !== call.gen || !call.room) return;
    const peer = getPeer(fromId, fromName);
    if (data.type === "offer") {
        const pc = createPeerConnection(peer, true, gen);
        await pc.setRemoteDescription(data.description);
        if (gen !== call.gen || peer.pc !== pc) return;
        // answer with our own microphone / camera through the slots the offer created
        for (const slot of pc.getTransceivers()) {
            const kind = slot.receiver.track.kind;
            slot.direction = "sendrecv";
            try { slot.sender.setStreams(call.stream); } catch (err) { /* older browsers */ }
            const track = call.stream.getTracks().find((t) => t.kind === kind);
            if (track) await slot.sender.replaceTrack(track);
        }
        await addQueuedCandidates(peer, pc);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        if (gen === call.gen && peer.pc === pc) sendSignal(fromId, { type: "answer", description: pc.localDescription });
    } else if (data.type === "answer" && peer.pc) {
        const pc = peer.pc;
        await pc.setRemoteDescription(data.description);
        if (gen !== call.gen || peer.pc !== pc) return;
        await addQueuedCandidates(peer, pc);
    } else if (data.type === "candidate" && data.candidate) {
        if (peer.pc && peer.pc.remoteDescription) { try { await peer.pc.addIceCandidate(data.candidate); } catch (err) { /* stale */ } }
        else peer.cand.push(data.candidate);
    }
}

// ---------- joining and leaving ----------
async function joinVoice(room) {
    if (!roomInfo(room) || call.busy) return;
    if (!joined || state !== "online") { setError("Still connecting. Try again in a moment."); return; }
    if (rooms.get(room).size >= VOICE_MAX && call.room !== room) { setError("That voice channel is full (" + VOICE_MAX + " people)."); return; }
    if (call.room) leaveVoice();
    const gen = ++call.gen;
    call.busy = true;
    call.pendingRoom = room;
    call.note = "";
    setError("");
    renderAll();
    try {
        const stream = await acquireMedia();
        if (gen !== call.gen) { stopStream(stream); return; }
        call.stream = stream;
        ensureAudioContext();
        if (!sendPacket("VCJOIN", myId, "", mySecret + "|" + room + "|" + flagsString())) throw new Error("not connected to the server");
        call.joinTimer = setTimeout(() => { if (gen === call.gen && call.busy) failJoin("The server didn't answer. Please try again.", gen); }, JOIN_WAIT_MS);
    } catch (err) {
        if (gen === call.gen) failJoin("Couldn't join the call: " + reasonOf(err), gen);
    }
}

function failJoin(text, gen) {
    if (gen !== call.gen) return;
    leaveVoice();
    setError(text);
}

// VCOK: the server put us in the channel. VCPEER packets (one per person already there) follow.
function onJoinOk(room) {
    if (!call.busy || !roomInfo(room)) return;
    clearTimeout(call.joinTimer);
    call.busy = false;
    call.room = room;
    logLine("System", "Joined voice channel " + roomInfo(room).name + ".");
    addMeter(myId, call.stream);
    // show ourselves straight away (the server's VCJOINED confirms it)
    setPresence(room, myId, myName, flagsString(), "");
    renderAll();
}

function onPeerPacket(m) {
    if (!call.room) return;
    const f = takeFields(m.payload, 2);            // tab, flags, picture
    if (!/^[a-z0-9]{1,24}$/.test(f[0]) || f[0] === myId) return;
    setPresence(call.room, f[0], m.name, f[1], f[2]);
    getPeer(f[0], m.name);
    const gen = call.gen;
    enqueue(() => offerTo(f[0], m.name, gen));
    renderAll();
}

function leaveVoice(note) {
    const wasIn = !!call.room || call.busy;
    call.gen++;                                    // everything still in flight for the old call is now stale
    clearTimeout(call.joinTimer);
    if (wasIn) sendPacket("VCLEAVE", myId, "", mySecret);
    call.peers.forEach((p) => closePeer(p));
    call.peers.clear();
    sigBuf.clear();
    stopMeters();
    stopStream(call.stream);
    call.stream = null;
    if (call.room) { const map = rooms.get(call.room); if (map) map.delete(myId); }
    call.room = "";
    call.busy = false;
    call.pendingRoom = "";
    call.note = note || "";
    if (wasIn && note) logLine("System", note);
    renderAll();
}

// ---------- packets from the server (called by chat.js) ----------
function onVoicePacket(m) {
    const mine = m.id === myId;
    if (m.type === "VCOK" && mine) onJoinOk(m.name);
    else if (m.type === "VCERR" && mine) {
        if (call.busy) failJoin(m.name, call.gen); else setError(m.name);
    }
    else if (m.type === "VCPEER" && mine) onPeerPacket(m);
    else if (m.type === "VCP" && mine) {
        if (listBuf) { const f = takeFields(m.payload, 3); listBuf.push({ room: f[0], tab: f[1], name: m.name, flags: f[2], pic: f[3] }); }
    }
    else if (m.type === "VCPEND" && mine) finishVoiceList();
    else if (m.type === "VCJOINED") {
        const f = takeFields(m.payload, 2);        // room, flags, picture
        if (!/^[a-z0-9]{1,24}$/.test(m.id)) return;
        rooms.forEach((map) => map.delete(m.id));  // a person is in one channel at a time
        setPresence(f[0], m.id, m.name, f[1], f[2]);
        if (m.id !== myId && f[0] === call.room) {
            getPeer(m.id, m.name);                 // they will send us an offer
            logLine("System", m.name + " joined your call.");
        }
        renderAll();
    }
    else if (m.type === "VCLEFT") {
        dropPresence(m.id);
        if (call.peers.has(m.id)) { removePeer(m.id); logLine("System", m.name + " left your call."); }
        if (m.id === myId && call.room === m.payload) leaveVoice("You were disconnected from the call.");
        renderAll();
    }
    else if (m.type === "VCFLAGS") {
        const f = takeFields(m.payload, 1);        // room, flags
        const p = rooms.get(f[0]) && rooms.get(f[0]).get(m.id);
        if (p && FLAGS_RE.test(f[1])) { p.flags = f[1]; renderAll(); }
    }
    else if (m.type === "VCSIG") onSignalPacket(m);
}

function finishVoiceList() {
    if (!listBuf) return;
    const mineNow = call.room ? rooms.get(call.room).get(myId) : null;
    rooms.forEach((map) => map.clear());
    listBuf.forEach((r) => { if (/^[a-z0-9]{1,24}$/.test(r.tab)) setPresence(r.room, r.tab, r.name, r.flags, r.pic); });
    if (mineNow && !rooms.get(call.room).has(myId)) rooms.get(call.room).set(myId, mineNow);
    listBuf = null;
    renderAll();
}

// ---------- hooks chat.js calls ----------
function voiceReady() {               // we are logged in (or the connection came back): ask who is in the voice channels
    listBuf = [];
    renderAll();
    sendPacket("VCLIST", myId, "", "");
}

function voiceSocketLost() {          // the server connection dropped: the server has already removed us from the call
    rooms.forEach((map) => map.clear());
    if (call.room || call.busy) leaveVoice("Connection lost. You were disconnected from the call.");
    else renderAll();
}

function voiceLogout() {
    leaveVoice();
    // also forget a Google / GitHub sign-in cookie, so the login page doesn't offer to continue as this person
    try { fetch("/logout", { method: "POST", keepalive: true }).catch(() => { }); } catch (err) { /* ignore */ }
}

function voiceRenamed(oldName, newName) {
    rooms.forEach((map) => map.forEach((p) => { if (p.name === oldName) p.name = newName; }));
    call.peers.forEach((p) => { if (p.name === oldName) p.name = newName; });
    renderAll();
}

// ---------- buttons ----------
vEl.join.addEventListener("click", () => joinVoice(viewRoom));
vEl.leave.addEventListener("click", () => leaveVoice("You left the call."));
vEl.mic.addEventListener("click", toggleMic);
vEl.cam.addEventListener("click", toggleCam);
vEl.deaf.addEventListener("click", toggleDeaf);
vEl.dockMic.addEventListener("click", toggleMic);
vEl.dockCam.addEventListener("click", toggleCam);
vEl.dockLeave.addEventListener("click", () => leaveVoice("You left the call."));
$("dockOpen").addEventListener("click", () => { if (call.room) openVoiceStage(call.room); });

window.addEventListener("pagehide", () => { if (call.room) sendPacket("VCLEAVE", myId, "", mySecret); });

renderAll();
