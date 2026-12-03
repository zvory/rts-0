import { AI_PROFILES } from "./lobby_view.js";
import { FloatingPanelPositioner, isMobileDebugPanelViewport } from "./floating_panel_positioner.js";
import { createImmediateTouchButtonActivation } from "./panel_touch_activation.js";

/**
 * Presentation boundary for profile-owned diagnostic sections.
 * No chat/trace parsing and no gameplay inference belongs in this panel.
 * @typedef {{kind:'rule-tree', title:string, nodes:Array, activeNode:string}} RuleTreeSection
 */
export class AiDiagnosticsPanel {
  constructor({ root, players = [], sectionsForPlayer = () => [], preview = true, getTick = () => 0 }) {
    this.preferences = createAiDiagnosticsPreferences();
    this.buttonBindings = [];
    this.preview = preview;
    this.getTick = getTick;
    this.players = players.filter((player) => player.isAi);
    this.sectionsForPlayer = sectionsForPlayer;
    if (!root || !this.players.length) return;
    this.el = document.createElement('aside');
    this.el.className = 'ai-diagnostics hud-panel';
    this.el.dataset.mode = preview ? 'preview' : 'recorded';
    this.el.setAttribute('aria-label', preview ? 'AI diagnostics preview' : 'Recorded AI diagnostics');
    const header = this.element('header', 'ai-diagnostics-header');
    const dragHandle = this.element('div', 'ai-diagnostics-drag-handle replay-analysis-drag-handle');
    dragHandle.tabIndex = 0;
    dragHandle.setAttribute('role', 'button');
    dragHandle.setAttribute('aria-label', 'Move AI diagnostics');
    dragHandle.setAttribute('aria-keyshortcuts', 'ArrowUp ArrowDown ArrowLeft ArrowRight Home');
    dragHandle.title = 'Drag to move. Arrow keys nudge. Home resets.';
    const grip = this.element('span', 'replay-analysis-grip', '::::');
    grip.setAttribute('aria-hidden', 'true');
    dragHandle.append(grip, this.element('h2', '', 'AI diagnostics'));
    const actions = this.element('div', 'replay-analysis-actions');
    this.collapseButton = this.element('button', 'ai-diagnostics-collapse', '▾');
    this.collapseButton.type = 'button';
    this.collapseButton.setAttribute('aria-controls', 'ai-diagnostics-tabs ai-diagnostics-body');
    this.bindButton(this.collapseButton, () => {
      this.preferences.collapsed = !this.preferences.collapsed;
      this.renderCollapsed();
      this.positioner?.constrainToViewport();
    });
    actions.append(this.collapseButton);
    header.append(dragHandle, this.element('span', 'ai-diagnostics-preview', preview ? 'Preview' : 'Recorded'), actions);
    this.tabs = this.element('div', 'ai-diagnostics-tabs');
    this.tabs.id = 'ai-diagnostics-tabs';
    this.tabs.setAttribute('role', 'tablist');
    this.tabs.setAttribute('aria-label', 'AI players');
    this.body = this.element('div', 'ai-diagnostics-body');
    this.body.id = 'ai-diagnostics-body';
    this.body.setAttribute('role', 'tabpanel');
    this.buttons = this.players.map((player) => {
      // Display labels only; telemetry is always selected by recorded player id.
      const label = AI_PROFILES.find((profile) => profile.id === (player.aiProfileId || player.name))?.label || player.name;
      const button = this.element('button', 'ai-diagnostics-tab', label);
      button.type = 'button';
      button.setAttribute('role', 'tab');
      button.setAttribute('aria-controls', this.body.id);
      button.style.setProperty('--ai-player-color', player.color || '#9caec2');
      this.bindButton(button, () => this.select(player.id));
      this.tabs.append(button);
      return button;
    });
    this.el.append(header, this.tabs, this.body);
    root.append(this.el);
    this.renderCollapsed();
    this.positioner = new FloatingPanelPositioner({
      root: this.el,
      defaultPosition: { left: 292, top: preview ? 190 : 242 },
      defaultSize: { width: 430, height: 600 },
      readPosition: () => this.preferences.position,
      savePosition: (position) => { this.preferences.position = position; },
      clearPosition: () => this.preferences.clearPosition(),
      isMobileViewport: isMobileDebugPanelViewport,
    });
    this.positioner.mount(dragHandle);
    this.select(this.players[0].id);
    this.positioner.constrainToViewport();
  }

  bindButton(button, onActivate) {
    const activation = createImmediateTouchButtonActivation((event) => {
      event.preventDefault?.();
      event.stopPropagation?.();
      onActivate();
    });
    const listeners = ['pointerdown', 'pointerup', 'pointercancel', 'pointerleave', 'click']
      .map((type) => [type, activation[type]]);
    for (const [type, handler] of listeners) button.addEventListener(type, handler);
    this.buttonBindings.push({ button, activation, listeners });
  }

  renderCollapsed() {
    const collapsed = this.preferences.collapsed;
    this.el.dataset.collapsed = String(collapsed);
    this.tabs.hidden = collapsed;
    this.body.hidden = collapsed;
    this.collapseButton.textContent = collapsed ? '▸' : '▾';
    const label = collapsed ? 'Expand AI diagnostics' : 'Collapse AI diagnostics';
    this.collapseButton.title = label;
    this.collapseButton.setAttribute('aria-label', label);
    this.collapseButton.setAttribute('aria-expanded', String(!collapsed));
  }

  element(tag, className, text = '') {
    const element = document.createElement(tag);
    element.className = className;
    element.textContent = text;
    return element;
  }

  select(id) {
    const player = this.players.find((entry) => entry.id === id);
    if (!player) return;
    this.selectedId = id;
    this.buttons.forEach((button, index) => button.setAttribute('aria-selected', String(this.players[index].id === id)));
    this.body.replaceChildren();
    const sections = this.sectionsForPlayer(player, this.getTick());
    this.signature = JSON.stringify(sections);
    for (const section of sections) {
      if (section.kind !== 'rule-tree') continue;
      const block = this.element('section', 'ai-diagnostics-section');
      block.append(this.element('h3', '', section.title));
      const activeNodes = new Set(section.activeNodes || [section.activeNode]);
      const activePath = new Set();
      for (const activeId of [...activeNodes, ...(section.alsoActive || [])]) {
        let node = section.nodes.find((entry) => entry.id === activeId);
        while (node && !activePath.has(node.id)) {
          activePath.add(node.id);
          node = section.nodes.find((entry) => entry.id === node.parent);
        }
      }
      const tree = this.element('div', 'ai-diagnostics-tree');
      for (const entry of section.nodes) {
        const row = this.element('div', 'ai-diagnostics-rule');
        row.style.setProperty('--rule-depth', entry.depth);
        row.dataset.active = activeNodes.has(entry.id) ? 'leaf' : activePath.has(entry.id) ? 'path' : 'false';
        row.append(this.element('span', 'ai-diagnostics-rule-guide', entry.depth ? '└' : ''));
        row.append(this.element('span', '', entry.text));
        if (row.dataset.active === 'leaf') row.append(this.element('span', 'ai-diagnostics-active-label', 'ACTIVE'));
        tree.append(row);
      }
      block.append(tree);
      this.body.append(block);
    }
    if (!sections.length) this.body.append(this.element('p', 'ai-diagnostics-empty', 'No diagnostics'));
    const recordedTick = sections.find((section) => section.decisionTick != null)?.decisionTick;
    this.body.append(this.element('div', 'ai-diagnostics-fixture', this.preview ? 'Sample data' : recordedTick != null ? `State since tick ${recordedTick}` : 'No recorded decision yet'));
  }

  update() {
    const player = this.players.find((entry) => entry.id === this.selectedId);
    if (!player || !this.el) return;
    const signature = JSON.stringify(this.sectionsForPlayer(player, this.getTick()));
    if (signature !== this.signature) this.select(player.id);
  }

  destroy() {
    this.positioner?.destroy();
    this.positioner = null;
    for (const { button, activation, listeners } of this.buttonBindings) {
      for (const [type, handler] of listeners) button.removeEventListener(type, handler);
      activation.reset();
    }
    this.buttonBindings = [];
    this.el?.remove();
    this.el = null;
    this.buttons = [];
    this.players = [];
  }
}

// Explicit fixtures for local appearance review. Each profile chooses its own sections.
// Replace this provider with structured, profile-authored telemetry after visual approval.
const ECO_DEFENSE_TREE = [
  { id: 'wounded', depth: 0, text: 'FOR EACH badly hurt non-Tank under fire' },
  { id: 'pull-back', parent: 'wounded', depth: 1, text: 'Pull back' },
  { id: 'home', depth: 0, text: 'IF base or defenders threatened' },
  { id: 'pause-expansion', parent: 'home', depth: 1, text: 'Pause expansion' },
  { id: 'enemy-tanks', parent: 'home', depth: 1, text: 'IF enemy Tanks' },
  { id: 'exposed', parent: 'enemy-tanks', depth: 2, text: 'Exposed defenders hold' },
  { id: 'launched', parent: 'enemy-tanks', depth: 2, text: 'IF force already launched' },
  { id: 'continue', parent: 'launched', depth: 3, text: 'Continue · wounded still pull back' },
  { id: 'staging', parent: 'enemy-tanks', depth: 2, text: 'ELSE stage other infantry + Tanks' },
  { id: 'infantry', parent: 'staging', depth: 3, text: 'Infantry: concave, 15–25 tiles from enemy' },
  { id: 'tanks', parent: 'staging', depth: 3, text: 'Tanks: 3 tiles behind infantry' },
  { id: 'enemy-moves', parent: 'staging', depth: 3, text: 'IF enemy moves' },
  { id: 'reform', parent: 'enemy-moves', depth: 4, text: 'Re-form infantry + Tank lines' },
  { id: 'weak', parent: 'staging', depth: 3, text: 'IF nearby force too weak' },
  { id: 'wait-strength', parent: 'weak', depth: 4, text: 'Keep forming · wait for strength' },
  { id: 'strong', parent: 'staging', depth: 3, text: 'ELSE enough nearby strength' },
  { id: 'not-ready', parent: 'strong', depth: 4, text: 'IF Tanks not ready' },
  { id: 'wait', parent: 'not-ready', depth: 5, text: 'Wait for Tanks' },
  { id: 'ready', parent: 'strong', depth: 4, text: 'ELSE' },
  { id: 'launch', parent: 'ready', depth: 5, text: 'Launch together' },
  { id: 'other-threat', parent: 'home', depth: 1, text: 'ELSE non-Tank threat' },
  { id: 'responders', parent: 'other-threat', depth: 2, text: 'FOR EACH responder' },
  { id: 'responder-strong', parent: 'responders', depth: 3, text: 'IF enough nearby strength' },
  { id: 'attack', parent: 'responder-strong', depth: 4, text: 'Attack' },
  { id: 'responder-weak', parent: 'responders', depth: 3, text: 'ELSE' },
  { id: 'withdraw', parent: 'responder-weak', depth: 4, text: 'Withdraw' },
  { id: 'peace', depth: 0, text: 'ELSE' },
  { id: 'posts', parent: 'peace', depth: 1, text: 'Defend posts' },
];

const PREVIEW_PROFILES = {
  eco_ai: (requestedNode) => {
    const activeNode = ECO_DEFENSE_TREE.some((node) => node.id === requestedNode) ? requestedNode : 'reform';
    return [{
      kind: 'rule-tree', title: 'Army control · defense', nodes: ECO_DEFENSE_TREE, activeNode,
      alsoActive: ['posts', 'peace', 'wounded', 'pull-back'].includes(activeNode) ? [] : ['pause-expansion'],
    }];
  },
};

export function aiDiagnosticsPreviewSections(player, activeNode = 'reform') {
  const aliases = { reforming: 'reform', 'enemy-closer': 'reform', waiting: 'wait', advancing: 'launch', holding: 'exposed', forming: 'staging' };
  return PREVIEW_PROFILES[player.aiProfileId]?.(aliases[activeNode] || activeNode) || [];
}

export function mountAiPanel(root, state, capabilities) {
  const query = new URLSearchParams(window.location.search);
  if (!capabilities.diagnostics?.observerAnalysis) return null;
  if (query.get('rtsAiDiagnosticsPreview') === '1') {
    return new AiDiagnosticsPanel({
      root, players: state.players,
      sectionsForPlayer: (player) => aiDiagnosticsPreviewSections({
        ...player, aiProfileId: previewProfileForPlayer(player, query),
      }, query.get('rtsAiDiagnosticsActiveNode') || query.get('rtsAiDiagnosticsPhase')),
    });
  }
  const artifact = query.get('replayArtifact');
  if (query.get('rtsAiDiagnostics') !== '1' || !artifact || !/^[A-Za-z0-9_-]{1,128}$/.test(artifact)) return null;
  let data = null;
  const abort = new AbortController();
  const panel = new AiDiagnosticsPanel({
    root, players: state.players, preview: false, getTick: () => state.tick,
    sectionsForPlayer: (player, tick) => recordedSectionsForPlayer(data, player.id, tick),
  });
  fetch(`/dev/replay-ai-diagnostics?replay=${encodeURIComponent(artifact)}`, { signal: abort.signal })
    .then((response) => {
      if (!response.ok) throw new Error(`Recorded diagnostics unavailable (${response.status})`);
      return response.json();
    })
    .then((payload) => { data = indexRecordedDiagnostics(payload, artifact); panel.update(); })
    .catch((error) => {
      if (!abort.signal.aborted && panel.el) {
        panel.body.replaceChildren(panel.element('p', 'ai-diagnostics-empty', error.message));
      }
    });
  return { update: () => panel.update(), destroy: () => { abort.abort(); panel.destroy(); } };
}

export function indexRecordedDiagnostics(payload, artifact) {
  if (payload?.schemaVersion !== 1 || payload.replayArtifact !== artifact || !Array.isArray(payload.profiles)
      || !Array.isArray(payload.timeline) || payload.timeline.length > 100000) throw new Error('Invalid recorded diagnostics');
  const byPlayer = new Map();
  for (const profile of payload.profiles) byPlayer.set(profile.playerId, { ...profile, samples: [] });
  for (const sample of payload.timeline) {
    const profile = byPlayer.get(sample.playerId);
    if (!profile || !Number.isInteger(sample.tick) || sample.tick < 0 || sample.tick > payload.finalTick) throw new Error('Invalid recorded decision tick');
    if (profile.samples.length && profile.samples[profile.samples.length - 1].tick > sample.tick) throw new Error('Unordered recorded decisions');
    profile.samples.push(sample);
  }
  return byPlayer;
}

export function recordedSectionsForPlayer(data, playerId, tick) {
  const profile = data?.get(playerId);
  if (!profile) return [];
  const samples = profile.samples;
  let low = 0, high = samples.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (samples[mid].tick <= tick) low = mid + 1;
    else high = mid;
  }
  const sample = low ? samples[low - 1] : null;
  return profile.sections.map((section) => ({
    ...section, activeNodes: sample?.activeNodes || [], decisionTick: sample?.tick,
    phase: sample ? sample.phase : 'No recorded decision yet',
  }));
}

// StartPayload omits profile ids. Explicit launch team/profile pairs supply only
// the local fixture binding; ambiguous teams deliberately expose no fixture.
export function previewProfileForPlayer(player, query) {
  if (player.aiProfileId) return player.aiProfileId;
  const profiles = query.getAll('rtsAi')
    .map((spec) => spec.split(':'))
    .filter(([team, profile, extra]) => Number(team) === Number(player.teamId) && profile && !extra)
    .map(([, profile]) => profile);
  return profiles.length === 1 ? profiles[0] : null;
}

// Independent preferences: moving/collapsing this panel never changes Analysis or Room Time.
export function createAiDiagnosticsPreferences(storage = null) {
  if (!storage) { try { storage = window.localStorage; } catch {} }
  const key = 'rts.aiDiagnosticsPanel';
  let saved = {};
  try { saved = JSON.parse(storage?.getItem(key) || '{}') || {}; } catch {}
  const normalizePosition = (position) => Number.isFinite(position?.left) && Number.isFinite(position?.top)
    ? { left: position.left, top: position.top } : null;
  const state = { collapsed: saved.collapsed === true, position: normalizePosition(saved.position) };
  const save = () => { try { storage?.setItem(key, JSON.stringify(state)); } catch {} };
  return {
    get collapsed() { return state.collapsed; },
    set collapsed(value) { state.collapsed = value === true; save(); },
    get position() { return state.position ? { ...state.position } : null; },
    set position(value) { state.position = normalizePosition(value); save(); },
    clearPosition() { state.position = null; save(); },
  };
}
