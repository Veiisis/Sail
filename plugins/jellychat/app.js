"use strict";
const $ = id => document.getElementById(id);
function notice(message, error = false) { $("notice").textContent = message; $("notice").classList.toggle("error", error); }
function element(tag, cls, content) { const node = document.createElement(tag); if (cls) node.className = cls; if (content != null) node.textContent = content; return node; }
async function api(path, args = {}, body, signal) {
  const q = new URLSearchParams(args);
  const res = await fetch("./api/" + path + (q.size ? "?" + q : ""), {
    credentials: "same-origin", cache: "no-store", signal,
    ...(body === undefined ? {} : {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(body)})
  });
  let data; try { data = res.status === 204 ? {} : await res.json(); } catch { data = {}; }
  if (!res.ok) {const err = new Error(data.Error || ("Request failed (" + res.status + "). Reopen JellyChat from Silo if needed.")); err.status = res.status; throw err;}
  return data;
}
function safeMedia(raw) {
  if (typeof raw !== "string") return null;
  try {const u = new URL(raw);return u.protocol === "https:" && ["cdn.discordapp.com","media.discordapp.net"].includes(u.hostname) && !u.username && !u.password ? u.href : null;} catch {return null;}
}
if (document.body.dataset.page === "admin") {
  async function setupStatus() {
    try {const c = await api("admin/status"); $("relayurl").value = c.URL || ""; notice(c.Connected ? "Connected to " + c.Guild + " / #" + c.Channel : "Relay not connected");}
    catch (e) {notice(e.message, true);}
  }
  $("method").addEventListener("change", () => {$("secret").value = ""; $("secretlabel").firstChild.textContent = $("method").value === "key" ? "Existing relay key" : "Discord connection code";});
  $("connectform").addEventListener("submit", async ev => {
    ev.preventDefault(); const button = ev.target.querySelector("button"); button.disabled=true;
    try {const method=$("method").value;const c=await api("admin/connect",{}, {URL:$("relayurl").value,Code:method==="code"?$("secret").value:"",Key:method==="key"?$("secret").value:""});$("secret").value="";notice("Connected to "+c.Guild+" / #"+c.Channel);}
    catch(e){notice(e.message,true);}finally{button.disabled=false;}
  });
  $("test").addEventListener("click", async()=>{try{const c=await api("admin/test",{},{});notice("Relay link verified. Bot "+(c.BotOnline?"online":"offline")+".");}catch(e){notice(e.message,true);}});
  setupStatus();
} else {
  let viewer = "", room = "", cursor = "0", epoch = 0, messages = new Set(), abort = null, stopped = false, sending = false, roomBusy = false, roomTimer = null, chatTimer = null;
  const roomNames = new Map();
  function stopRoom(){epoch++;room="";cursor="0";messages=new Set();if(abort)abort.abort();clearTimeout(chatTimer);$("messages").replaceChildren(element("div","empty","Choose a private room."));$("roomname").textContent="Select a room";$("members").hidden=true;$("members").replaceChildren();$("text").value="";$("attachment").value="";$("filename").textContent="";for(const id of ["text","attachment","send","membersbtn"])$(id).disabled=true;}
  function stopAll(message) {stopped=true;clearTimeout(roomTimer);stopRoom();$("chatbox").hidden=true;$("pairbox").hidden=true;notice(message,true);}
  function fail(e){if(e.name==="AbortError")return;if(e.status===409||e.status===401){stopAll("Your Silo session or profile changed. Reopen JellyChat from the Silo menu.");return;}notice(e.message,true);}
  async function start() {
    stopped=false;clearTimeout(roomTimer);stopRoom();
    try{
      const s=await api("status");viewer=s.Viewer;$("identity").textContent=s.Name+(s.Linked?" · "+s.DiscordName:"");
      $("pairbox").hidden=s.Linked;$("chatbox").hidden=!s.Linked;
      notice(s.Linked?"Connected to "+s.Guild:"Link your Discord account to see rooms.");
      if(s.Linked)refreshRooms();
    }catch(e){stopAll(e.message);}
  }
  function request(path, data={}, body, signal){return api(path,{viewer,...data},body,signal);}
  async function refreshRooms() {
    if(stopped||roomBusy)return;roomBusy=true;clearTimeout(roomTimer);
    try{
      const data = await request("rooms");if(stopped)return;
      roomNames.clear();for(const r of data.Rooms||[])if(typeof r.Id==="string")roomNames.set(r.Id,r.Name);
      if(room&&!roomNames.has(room)){stopRoom();notice("You no longer have access to that room.",true);}
      $("roomlist").replaceChildren();for(const [id,name] of roomNames) {
        const b=element("button","room"+(room===id?" active":""),"# "+name);b.type="button";b.addEventListener("click",()=>selectRoom(id));$("roomlist").append(b);
      }
      $("noRooms").hidden=roomNames.size!==0;
      if(!room&&roomNames.size===1)selectRoom(roomNames.keys().next().value);
    }catch(e){fail(e);if(!stopped)stopRoom();}
    finally{roomBusy=false;if(!stopped)roomTimer=setTimeout(refreshRooms,12000);}
  }
  function selectRoom(id){if(!roomNames.has(id)||id===room)return;stopRoom();room=id;$("roomname").textContent="# "+roomNames.get(id);$("roomstatus").textContent="Private Discord room";$("messages").replaceChildren();for(const e of $("roomlist").children)e.classList.toggle("active",e.textContent==="# "+roomNames.get(id));for(const e of ["text","attachment","send","membersbtn"])$(e).disabled=false;abort=new AbortController();poll(epoch);}
  function addMessage(m){
    if(!m||typeof m.Id!=="string"||messages.has(m.Id))return;messages.add(m.Id);
    const sc=$("messages");const nearBottom=sc.scrollHeight-sc.scrollTop-sc.clientHeight<100;
    const row=element("article","message");const ava=element("div","avatar",(m.UserName||"?").slice(0,1).toUpperCase());
    const avatar=safeMedia(m.AvatarUrl);if(avatar){const im=element("img");im.src=avatar;im.alt="";ava.replaceChildren(im);}
    const body=element("div","messagebody");const head=element("div","messagehead");head.append(element("strong",null,m.UserName||"Discord"));
    const time=new Date(m.Time);if(!isNaN(time)){const t=element("time",null,time.toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"}));t.dateTime=time.toISOString();head.append(t);}
    body.append(head);if(m.Watching)body.append(element("div","watching","Watching "+m.Watching));
    let payload=typeof m.Text==="string"?m.Text:"";if(payload)body.append(element("div","payload",payload));
    const media=safeMedia(m.Media);if(media){const el=element(m.MediaKind==="video"?"video":"img","media");el.src=media;if(el.tagName==="VIDEO"){el.controls=true;el.preload="none";}else{el.alt="Discord attachment";el.loading="lazy";}body.append(el);}
    row.append(ava,body);sc.append(row);while(sc.children.length>150){sc.firstElementChild.remove();}
    if(nearBottom||messages.size===1)sc.scrollTop=sc.scrollHeight;
  }
  async function poll(myEpoch) {
    if(stopped||myEpoch!==epoch||!room)return;
    try {
      const data=await request("messages",{room,after:cursor},undefined,abort.signal);
      if(stopped||myEpoch!==epoch)return;
      for(const msg of data.Messages||[]){addMessage(msg);if(typeof msg.Id==="string")cursor=msg.Id;}
      $("roomstatus").textContent="Private Discord room · connected";
    }catch(e){
      if(myEpoch!==epoch)return;fail(e);
      if(e.status===403||e.status===404){stopRoom();refreshRooms();return;}
      // Hide history on any access-check failure rather than showing stale private content.
      if(e.name!=="AbortError"&&!stopped){$("messages").replaceChildren(element("div","empty","Connection interrupted. Rechecking access…"));messages.clear();cursor="0";}
    }finally{if(!stopped&&myEpoch===epoch&&room)chatTimer=setTimeout(()=>poll(myEpoch),3000);}
  }
  $("pairform").addEventListener("submit",async e=>{e.preventDefault();const button=e.target.querySelector("button");button.disabled=true;try{await request("account/pair",{}, {Code:$("paircode").value.trim()});$("paircode").value="";await start();}catch(e){fail(e);}finally{button.disabled=false;}});
  $("unlink").addEventListener("click",async()=>{if(!confirm("Disconnect this Silo profile from Discord?"))return;try{await request("account/unlink",{},{});await start();}catch(e){fail(e);}});
  $("refresh").addEventListener("click",refreshRooms);
  $("membersbtn").addEventListener("click",async()=>{if(!$("members").hidden){$("members").hidden=true;return;}const current=epoch;try{const data=await request("members",{room});if(current!==epoch)return;$("members").replaceChildren();for(const m of data.Members||[])if(m.ChannelAllowed)$("members").append(element("div","member",m.Name+(m.Owner?" · owner":"")));$("members").hidden=false;}catch(e){fail(e);}});
  $("attachment").addEventListener("change",()=>{$("filename").textContent=$("attachment").files[0]?.name||"";});
  function newID(){const a=new Uint8Array(16);crypto.getRandomValues(a);return Array.from(a,n=>n.toString(16).padStart(2,"0")).join("");}
  $("composer").addEventListener("submit",async e=>{
    e.preventDefault();if(sending||!room)return;const current=epoch;const target=room;const text=$("text").value;const file=$("attachment").files[0];if(!text.trim()&&!file)return;
    sending=true;$("send").disabled=true;
    try{
      let image="";if(file){if(file.size>2*1024*1024)throw new Error("Choose an image up to 2 MiB.");const ab=new Uint8Array(await file.arrayBuffer());let raw="";for(let i=0;i<ab.length;i+=8192)raw+=String.fromCharCode(...ab.subarray(i,i+8192));image=btoa(raw);}
      if(current!==epoch)return;
      await request("send",{room:target},{Text:text,Image:image,ClientID:newID()});if(current!==epoch)return;
      $("text").value="";$("attachment").value="";$("filename").textContent="";notice("Sent");
    }catch(e){if(current===epoch)fail(e);}finally{sending=false;$("send").disabled=!room;}
  });
  $("text").addEventListener("keydown",e=>{if(e.key==="Enter"&&!e.shiftKey&&!e.isComposing){e.preventDefault();$("composer").requestSubmit();}});
  $("popout").addEventListener("click",()=>window.open(location.pathname,"_blank","noopener,noreferrer,width=460,height=720"));
  window.addEventListener("pagehide",()=>{stopped=true;clearTimeout(roomTimer);if(abort)abort.abort();clearTimeout(chatTimer);});
  start();
}
