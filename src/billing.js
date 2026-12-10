// Billing: client-side entitlement layer (PLACEHOLDER until launch).
// While CONFIG.paywall is false every feature is free (beta). When the product launches:
//   1. Deploy backend/ (Supabase + Stripe), set CONFIG.apiBase to its functions URL.
//   2. Set CONFIG.paywall = true (or let /engine-config switch it on remotely).
// The client is never the source of truth: the server decides the plan, the client only hides UI.
const Billing = (() => {
  const CONFIG = {
    apiBase: "",          // e.g. "https://<project>.supabase.co/functions/v1"
    paywall: false,       // beta: everything unlocked
    freeBatch: 3,         // videos per drop on the free plan
  };
  // feature -> minimum plan
  const FEATURES = { mode_alt: "pro", mode_fps: "pro", strength_strong: "pro", batch: "pro", res_4k: "pro" };
  const plans = [
    { id: "free", name: "Free", price: "$0", note: "Mode Otomatis & Standar, 3 video sekaligus" },
    { id: "pro_month", name: "Pro bulanan", price: "$6.99", note: "Semua mode, tanpa batas, update engine prioritas" },
    { id: "pro_year", name: "Pro tahunan", price: "$39", note: "Hemat 50%" },
  ];
  let state = { plan: "free", token: null, engines: null };
  let promptHandler = () => {};

  const store = {
    get() { try { return JSON.parse(localStorage.getItem("ttp_license") || "null"); } catch (e) { return null; } },
    set(v) { try { localStorage.setItem("ttp_license", JSON.stringify(v)); } catch (e) {} },
  };
  async function api(path, opt) {
    const r = await fetch(CONFIG.apiBase + path, { ...opt, headers: { "content-type": "application/json", ...(state.token ? { authorization: "Bearer " + state.token } : {}) } });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || "HTTP " + r.status);
    return r.json();
  }

  return {
    get paywall() { return CONFIG.paywall; },
    plans,
    isPro() { return state.plan === "pro"; },
    can(feature) { return !CONFIG.paywall || state.plan === "pro" || FEATURES[feature] !== "pro"; },
    limit(kind) { return kind === "batch" && CONFIG.paywall && state.plan !== "pro" ? CONFIG.freeBatch : Infinity; },
    // remote engine status: "ok" | "patched" | "fixing"; unknown engines count as ok
    engineOk(id) { return !state.engines || !state.engines[id] || state.engines[id].status === "ok"; },
    engineParams(id) { return (state.engines && state.engines[id] && state.engines[id].params) || {}; },
    label() { return !CONFIG.paywall ? "Beta · semua fitur gratis" : state.plan === "pro" ? "Pro aktif" : "Free · Upgrade"; },
    onPrompt(fn) { promptHandler = fn; },
    prompt(text) { promptHandler(text || ""); },
    // analytics placeholder: never send file names or content
    track(event, props) { if (CONFIG.apiBase && CONFIG.paywall) api("/track", { method: "POST", body: JSON.stringify({ event, props }) }).catch(() => {}); },
    async init() {
      const saved = store.get();
      if (saved) { state.token = saved.token; state.plan = saved.plan || "free"; }
      if (!CONFIG.apiBase) return;
      try {
        const cfg = await api("/engine-config");
        state.engines = cfg.engines || null;
        if (typeof cfg.paywall === "boolean") CONFIG.paywall = cfg.paywall;
      } catch (e) {}
      if (state.token) {
        try { const ent = await api("/entitlements"); state.plan = ent.plan; store.set({ token: state.token, plan: ent.plan }); }
        catch (e) { state.plan = "free"; }
      }
    },
    async activate(key) {
      if (!key) return "Masukkan kode lisensi.";
      if (!CONFIG.apiBase) return "Aktivasi belum tersedia di versi beta. Semua fitur sudah terbuka.";
      try {
        const r = await api("/activate-license", { method: "POST", body: JSON.stringify({ key }) });
        state.token = r.token; state.plan = r.plan; store.set({ token: r.token, plan: r.plan });
        return r.plan === "pro" ? "Pro aktif. Terima kasih!" : "Kode diterima, tapi paketnya tidak aktif.";
      } catch (e) { return "Kode tidak valid: " + e.message; }
    },
    async checkout(planId) {
      if (!CONFIG.apiBase) return null;
      const r = await api("/create-checkout", { method: "POST", body: JSON.stringify({ plan: planId }) });
      return r.url; // open with a plain link; window.open is blocked inside some frames
    },
  };
})();
