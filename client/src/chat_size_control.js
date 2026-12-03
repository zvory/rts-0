const STORAGE_KEY = "rts.chat.size";
let sizePreference;

function normalize(value) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(0, Math.min(100, number)) : 100;
}

export function initializeChatSize() {
  if (sizePreference === undefined) {
    try {
      sizePreference = normalize(globalThis.localStorage?.getItem(STORAGE_KEY) ?? 100);
    } catch {
      sizePreference = 100;
    }
  }
  globalThis.document?.documentElement?.style.setProperty("--game-chat-font-size", `${12 + sizePreference * 0.16}px`);
}

export function renderChatSizeControl(root) {
  initializeChatSize();
  const row = document.createElement("label");
  row.className = "audio-slider";
  const label = document.createElement("span");
  label.className = "audio-slider-label";
  label.textContent = "Chat size";
  const input = document.createElement("input");
  input.id = "chat-size-slider";
  input.type = "range";
  input.min = "0";
  input.max = "100";
  input.step = "1";
  input.value = String(sizePreference);
  input.title = "Player chat size. Maximum keeps the original size; gameplay warnings stay unchanged.";
  const sync = () => {
    input.setAttribute("aria-valuetext", `${sizePreference}%`);
  };
  input.addEventListener("input", () => {
    sizePreference = normalize(input.value);
    initializeChatSize();
    sync();
    try {
      globalThis.localStorage?.setItem(STORAGE_KEY, String(sizePreference));
    } catch {
      // Keep the preference for this session when storage is unavailable.
    }
  });
  sync();
  row.append(label, input);
  root.appendChild(row);
}
