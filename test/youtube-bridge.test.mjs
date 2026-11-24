import assert from "node:assert/strict";
import vm from "node:vm";
import { createHarness } from "./fixtures.mjs";

function bridgeHarness({ blockedScripts = false, frozenHooks = false, noUnsafeWindow = false, host = "www.youtube.com", path = "/watch?v=abcdefghijk", extraPlayers = [] } = {}) {
  const { youtubeApi: api, context, transport } = createHarness();
  const events = new EventTarget();
  const document = new EventTarget();
  const attributes = new Map();
  document.documentElement = {
    getAttribute: (name) => attributes.get(name) ?? null,
    setAttribute: (name, value) => attributes.set(name, value),
  };
  const videoId = "abcdefghijk";
  const captionUrl = `https://${host}/api/timedtext?v=${videoId}&lang=en`;
  const player = {
    getPlayerResponse: () => ({
      videoDetails: { videoId: extraPlayers.length ? "other000000" : videoId, title: "Fixture Video" },
      captions: {
        playerCaptionsTracklistRenderer: { captionTracks: [{ baseUrl: captionUrl, languageCode: "en", vssId: ".en" }] },
      },
    }),
  };
  document.querySelector = (selector) => (selector === "#movie_player" ? player : null);
  if (extraPlayers.length) {
    document.querySelectorAll = (selector) => (selector === ".html5-video-player" ? extraPlayers : []);
  }
  const location = { origin: `https://${host}`, href: `https://${host}${path}` };
  const loads = [];
  const root = {
    document, location,
    fetch: async (url) => { loads.push(url); return new Response('{"events":[]}'); },
    XMLHttpRequest: class { open() {} },
    addEventListener: events.addEventListener.bind(events),
    removeEventListener: events.removeEventListener.bind(events),
    postMessage(data) {
      queueMicrotask(() => {
        const event = new Event("message");
        Object.assign(event, { data, source: null, origin: location.origin });
        events.dispatchEvent(event);
      });
    },
  };
  if (frozenHooks) {
    Object.defineProperty(root, "fetch", { writable: false });
    Object.freeze(root.XMLHttpRequest.prototype);
  }
  const pageContext = vm.createContext({ window: root, document, location, URL, URLSearchParams, AbortController, CustomEvent });
  const inject = (element) => {
    if (blockedScripts) throw new Error("Blocked by page CSP");
    if (!element.removed) vm.runInContext(element.textContent, pageContext);
  };
  document.head = { append: inject };
  document.createElement = () => ({ remove() { this.removed = true; } });
  Object.assign(context, {
    document, location, window: { ...root }, unsafeWindow: noUnsafeWindow ? undefined : root, CustomEvent, URLSearchParams,
    GM_addElement(_tag, values) {
      const element = { ...values, remove() { this.removed = true; } };
      inject(element);
      return element;
    },
  });
  return { api, context, transport, loads, captionUrl, videoId };
}

for (const options of [
  {},
  { blockedScripts: true },
  { blockedScripts: true, frozenHooks: true },
  { host: "m.youtube.com", path: "/watch?v=abcdefghijk" },
  { host: "www.youtube.com", path: "/shorts/abcdefghijk" },
]) {
  const { api, transport, captionUrl, videoId } = bridgeHarness(options);
  const snapshot = await api.captionBridgeRequest("snapshot", { videoId });
  assert.equal(snapshot.videoId, videoId);
  assert.equal(snapshot.title, "Fixture Video");
  assert.equal(await api.captionBridgeRequest("load", { url: captionUrl }), '{"events":[]}');
  assert.equal(transport.history.length, 0);
}

// Multiple players: ignore inline preview player with wrong videoId, match the real player.
{
  const previewPlayer = { getPlayerResponse: () => ({ videoDetails: { videoId: "preview0000" }, captions: {} }) };
  const targetPlayer = {
    getPlayerResponse: () => ({
      videoDetails: { videoId: "abcdefghijk", title: "Target Short" },
      captions: { playerCaptionsTracklistRenderer: { captionTracks: [{ baseUrl: "https://www.youtube.com/api/timedtext?v=abcdefghijk&lang=en", languageCode: "en", vssId: ".en" }] } },
    }),
  };
  const { api } = bridgeHarness({ extraPlayers: [previewPlayer, targetPlayer] });
  const snap = await api.captionBridgeRequest("snapshot", { videoId: "abcdefghijk" });
  assert.equal(snap.videoId, "abcdefghijk");
  assert.equal(snap.title, "Target Short");
}

const { api, loads } = bridgeHarness({ blockedScripts: true });
await assert.rejects(api.captionBridgeRequest("load", { url: "https://evil.example/api/timedtext?v=abcdefghijk" }), /Invalid caption request/);
assert.equal(loads.length, 0);

const controller = new AbortController();
const cancelled = api.captionBridgeRequest("snapshot", {}, controller.signal);
controller.abort();
await assert.rejects(cancelled, (error) => error.name === "AbortError");

const blocked = bridgeHarness({ blockedScripts: true, noUnsafeWindow: true });
blocked.context.setTimeout = (callback) => setTimeout(callback, 10);
await assert.rejects(blocked.api.captionBridgeRequest("snapshot"), /caption bridge could not start/);

console.log("YouTube isolated-world bridge checks passed");
