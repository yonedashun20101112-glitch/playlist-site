import "./boot.2d1c10d94749c1f6.mjs";

const mount = "/playlist-site/";
const isAdmin = () => new URLSearchParams(location.search).has("admin") ||
  ["#admin","#admin-expired"].includes(location.hash);
async function start() {
  if (![mount, mount+"index.html"].includes(location.pathname)) throw Error("mount");
  const params = new URLSearchParams(location.search);
  if (params.get("state")?.startsWith("dslpwa_") && (params.has("code") || params.has("error"))) {
    location.replace("./spotify-callback.html"+location.search);
    return;
  }
  if (isAdmin()) {
    location.replace("./admin.html");
    return;
  }
  window.addEventListener("hashchange", event => {
    if (!isAdmin()) return;
    event.stopImmediatePropagation();
    location.replace("./admin.html");
  }, {capture:true});

  // The poster and Skip are already live. Playback must not wait for, or hold up, HOME.
  if (document.getElementById("opening")) {
    void import("./opening.5a26c678d61b7dec.mjs").then(player=>player.opening()).catch(()=>{});
  }

  // An incumbent legacy worker caches even same-origin data. Do not start the adapter under it.
  const sw = navigator.serviceWorker;
  if (sw && isSecureContext) {
    const url = new URL(mount+"sw.js?dsl-production=2", location.origin);
    const incumbent = sw.controller;
    const registration = sw.register(url, {scope:mount, updateViaCache:"none"});
    if (!incumbent) registration.catch(()=>{});
    else await new Promise((ok, no) => {
      let registered = false, watching;
      const finish = err => {
        clearTimeout(timer);
        sw.removeEventListener("controllerchange", check);
        watching?.removeEventListener("statechange", check);
        if (err) no(err); else ok();
      };
      const check = () => {
        const current = sw.controller;
        if (watching !== current) {
          watching?.removeEventListener("statechange", check);
          watching = current;
          watching?.addEventListener("statechange", check);
        }
        if (registered && current?.scriptURL === url.href && current.state === "activated") finish();
      };
      const timer = setTimeout(()=>finish(Error("worker handover")), 10000);
      sw.addEventListener("controllerchange", check);
      registration.then(()=>{registered=true;check();}, finish);
    });
  }
  if (!isAdmin()) await import("./app.470d9d45e625e61c.mjs");
}
start().catch(() => {
  document.getElementById("opening")?.dismissOpening?.();
  const message = document.createElement("p");
  message.setAttribute("role","status");
  message.textContent = "更新を完了できませんでした。通信状態を確認してください。";
  const retry = document.createElement("button");
  retry.type = "button"; retry.textContent = "再読み込み"; retry.onclick = () => location.reload();
  document.querySelector("main").replaceChildren(message, retry);
});
