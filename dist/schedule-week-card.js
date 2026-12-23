/*
 * Schedule Week Card for Home Assistant
 * A week view and drag-to-edit day plan on top of the Scheduler component
 * (nielsfaber/scheduler-component). The card is only the screen: schedules are
 * stored and run by Scheduler, so they keep working without this card.
 *
 * Plain web component, no outside libraries.
 */
const SWC_VERSION = '0.3.0';

const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const DAY_SHORT = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const DAY_ABBR = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DAY_FULL = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const STEP = 15; // minutes

// Colours (Ben, 6 Dec): heating Frost blue, Eco green, Comfort orange; lights On orange, Off grey.
const PRESET_STATES = {
  comfort: { label: 'Comfort', bg: '#F28C38', fg: '#2B1400', strong: '#F28C38' },
  eco: { label: 'Eco', bg: '#3DAA66', fg: '#06240F', strong: '#3DAA66' },
  frost: { label: 'Frost', bg: '#4A8FE0', fg: '#061C38', strong: '#4A8FE0' },
};
const SWITCH_STATES = {
  on: { label: 'On', bg: '#F28C38', fg: '#2B1400', strong: '#F28C38' },
  off: { label: 'Off', bg: '#C9CED5', fg: '#22272E', strong: '#9AA2AD' },
};
const NONE_STATE = { label: 'No change', bg: 'repeating-linear-gradient(135deg,#D5D9DE 0 4px,#EEF0F2 4px 8px)', fg: '#22272E', strong: '#9AA2AD', none: true };
const NONE_STATE_DARK = { label: 'No change', bg: 'repeating-linear-gradient(135deg,#3D434B 0 4px,#2C3036 4px 8px)', fg: '#E6E8EB', strong: '#6B737D', none: true };
// Dark-theme versions (used when Home Assistant is in dark mode)
const PRESET_STATES_DARK = {
  comfort: { label: 'Comfort', bg: '#E57A2A', fg: '#1E0E00', strong: '#F28C38' },
  eco: { label: 'Eco', bg: '#2E9A57', fg: '#03190A', strong: '#3DAA66' },
  frost: { label: 'Frost', bg: '#3B7DD0', fg: '#03142A', strong: '#4A8FE0' },
};
const SWITCH_STATES_DARK = {
  on: { label: 'On', bg: '#E57A2A', fg: '#1E0E00', strong: '#F28C38' },
  off: { label: 'Off', bg: '#4A5058', fg: '#E6E8EB', strong: '#6B737D' },
};

/* ---------- time helpers ---------- */
function toMin(t) {
  if (t === null || t === undefined || t === '') return null;
  const p = String(t).split(':');
  return parseInt(p[0], 10) * 60 + parseInt(p[1] || '0', 10);
}
function fmt(m) {
  if (m >= 1440) m = 1440;
  const h = Math.floor(m / 60), mm = m % 60;
  return String(h).padStart(2, '0') + ':' + String(mm).padStart(2, '0');
}
function toHms(m) {
  return fmt(m % 1440) + ':00';
}
function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/* ---------- day coverage ----------
 * A "cell" is (day index 0–6, holiday flag). Workday = Mon–Fri non-holiday.
 * Weekend = Sat/Sun plus any holiday (as Scheduler does with Workday).
 */
function cellsFor(weekdays) {
  const cells = new Set();
  const add = (d, h) => cells.add(d + ':' + h);
  for (const w of weekdays || []) {
    if (w === 'daily') { for (let d = 0; d < 7; d++) { add(d, 0); add(d, 1); } }
    else if (w === 'workday') { for (let d = 0; d < 5; d++) add(d, 0); }
    else if (w === 'weekend') { for (let d = 0; d < 7; d++) add(d, 1); add(5, 0); add(6, 0); }
    else { const d = DAYS.indexOf(w); if (d >= 0) { add(d, 0); add(d, 1); } }
  }
  return cells;
}
function allCells() { return cellsFor(['daily']); }
function sameSet(a, b) { if (a.size !== b.size) return false; for (const x of a) if (!b.has(x)) return false; return true; }
function cellsToWeekdays(cells) {
  if (cells.size === 0) return [];
  if (sameSet(cells, allCells())) return ['daily'];
  if (sameSet(cells, cellsFor(['workday']))) return ['workday'];
  if (sameSet(cells, cellsFor(['weekend']))) return ['weekend'];
  const out = [];
  for (let d = 0; d < 7; d++) if (cells.has(d + ':0') || cells.has(d + ':1')) out.push(DAYS[d]);
  return out;
}
function describeDays(weekdays) {
  const w = weekdays || [];
  if (w.includes('daily') || w.length === 7) return 'Every day';
  if (w.length === 1 && w[0] === 'workday') return 'Workdays';
  if (w.length === 1 && w[0] === 'weekend') return 'Weekends + bank holidays';
  const idx = w.map((x) => DAYS.indexOf(x)).filter((x) => x >= 0).sort();
  if (idx.join() === '0,1,2,3,4') return 'Mon–Fri';
  if (idx.join() === '5,6') return 'Sat · Sun';
  return idx.map((i) => DAY_ABBR[i]).join(' · ') || 'No days';
}

/* ---------- the card ---------- */
class ScheduleWeekCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    this._items = [];      // full Scheduler items for this tag
    this._default = null;  // fallback item
    this._screen = 'list';
    this._edit = null;     // draft while editing
    this._loading = false;
    this._sig = '';
    this._holidays = {};   // 'YYYY-MM-DD' -> true when not a workday
    this._error = '';
  }

  static getStubConfig() {
    return { entity: '', kind: 'switch', tag: 'my-schedule', default: 'off' };
  }

  setConfig(config) {
    if (config && config.view === 'spacer') { this._config = Object.assign({}, config); this._states = SWITCH_STATES; this._render(); return; }
    if (!config || !config.entity) throw new Error('Set entity (the device to schedule)');
    if (!config.tag) throw new Error('Set tag (a short name for this device\'s schedules)');
    // Kinds: 'switch' (on/off), 'climate_preset' (Comfort/Eco/Frost on a climate entity),
    // 'select_preset' (Comfort/Eco/Frost written to an input_select – Heating v3 schedule layer;
    // optional preset_entity = the VT thermostat whose preset temperatures the header shows).
    const kind = config.kind || (config.entity.startsWith('climate.') ? 'climate_preset'
      : (config.entity.startsWith('input_select.') ? 'select_preset' : 'switch'));
    if (!['switch', 'climate_preset', 'select_preset'].includes(kind)) throw new Error('kind must be switch, climate_preset or select_preset');
    this._config = Object.assign({ view: 'week', title: '' }, config, { kind });
    this._states = kind !== 'switch' ? PRESET_STATES : SWITCH_STATES;
    if ((config.default || '') === 'none') this._states = Object.assign({}, this._states, { none: NONE_STATE });
    this._dark = undefined;
    this._defaultState = config.default || (kind !== 'switch' ? 'eco' : 'off');
    this._noneMode = this._defaultState === 'none';
    // Today strip only: `attached` draws just the bar, inside the bottom edge of the card above it.
    this._attached = this._config.view === 'today' && this._config.attached === true;
    this.toggleAttribute('attached', this._attached);
    this._render();
  }

  getCardSize() { const v = this._config && this._config.view; return v === 'today' ? 1 : (v === 'today_large' ? 2 : 8); }

  set hass(hass) {
    this._hass = hass;
    if (this._config && this._config.view === 'spacer') return;
    const dark = !!(hass.themes && hass.themes.darkMode);
    if (dark !== this._dark) {
      this._dark = dark;
      const preset = this._config.kind !== 'switch';
      this._states = preset ? (dark ? PRESET_STATES_DARK : PRESET_STATES) : (dark ? SWITCH_STATES_DARK : SWITCH_STATES);
      if (this._noneMode) this._states = Object.assign({}, this._states, { none: dark ? NONE_STATE_DARK : NONE_STATE });
      this._render();
    }
    // Reload when any of this tag's schedules change state or appear/disappear.
    const ents = this._scheduleEntities();
    const sig = ents.map((e) => e + '=' + (hass.states[e] && hass.states[e].state) + '@' + (hass.states[e] && hass.states[e].last_updated)).join('|')
      + '#' + (hass.states[this._config.entity] && hass.states[this._config.entity].state);
    if (sig !== this._sig) {
      this._sig = sig;
      this._load();
    }
  }

  /* ----- data ----- */
  _scheduleEntities() {
    if (!this._hass) return [];
    const tag = this._config.tag, dtag = tag + '-default';
    return Object.keys(this._hass.states).filter((e) => {
      if (!e.startsWith('switch.schedule_')) return false;
      const t = this._hass.states[e].attributes.tags || [];
      return t.includes(tag) || t.includes(dtag);
    }).sort();
  }

  async _load() {
    if (!this._hass || this._loading) { this._reloadPending = true; return; }
    this._loading = true;
    try {
      const ents = this._scheduleEntities();
      const items = [];
      // A schedule's entity_id comes from its name, so it can't be used as its id.
      // 1) Scheduler's own list command gives every schedule with its entity_id.
      let list = null;
      try { list = await this._hass.callWS({ type: 'scheduler' }); } catch (err) { list = null; }
      for (const e of ents) {
        let it = Array.isArray(list) ? list.find((x) => x.entity_id === e) : null;
        if (it && !it.timeslots) it = null;
        if (!it) {
          // 2) The schedule_id is the entity's unique_id in the entity registry.
          let id = null;
          try { const reg = await this._hass.callWS({ type: 'config/entity_registry/get', entity_id: e }); id = reg && reg.unique_id; } catch (err) { id = null; }
          // 3) Last resort: older random ids match the entity_id.
          if (!id) id = e.replace('switch.schedule_', '');
          try { it = await this._hass.callWS({ type: 'scheduler/item', schedule_id: id }); } catch (err) { it = null; }
        } else if (Array.isArray(list)) {
          try { const full = await this._hass.callWS({ type: 'scheduler/item', schedule_id: it.schedule_id }); if (full) it = full; } catch (err) { /* list entry is enough */ }
        }
        if (it) { it = Object.assign({}, it); it._entity = e; it._enabled = this._hass.states[e].state !== 'off'; items.push(it); }
      }
      if (ents.length && !items.length) this._error = 'Could not read the schedules from Scheduler.';
      const dtag = this._config.tag + '-default';
      const defaults = items.filter((i) => (i.tags || []).includes(dtag));
      this._default = defaults[0] || null;
      this._extraDefaults = defaults.slice(1);
      this._items = items.filter((i) => !(i.tags || []).includes(dtag));
      await this._loadHolidays();
      if (items.length || !ents.length) this._error = '';
    } catch (err) {
      this._error = 'Could not read the schedules: ' + (err && err.message ? err.message : err);
    }
    this._loading = false;
    if (this._screen !== 'edit') this._render();
    if (this._reloadPending) { this._reloadPending = false; this._load(); }
  }

  async _loadHolidays() {
    // Ask the Workday integration about each day this week (optional).
    const ent = this._config.workday_entity || 'binary_sensor.workday_sensor';
    if (!this._hass.states[ent]) return;
    const days = this._weekDates();
    for (const d of days) {
      const key = d.iso;
      if (key in this._holidays) continue;
      try {
        const res = await this._hass.callService('workday', 'check_date', { check_date: key }, { entity_id: ent }, false, true);
        const r = res && res.response && res.response[ent];
        this._holidays[key] = r ? r.workday === false && d.idx < 5 : false;
      } catch (err) { this._holidays[key] = false; }
    }
  }

  _weekDates() {
    const now = new Date();
    const dow = (now.getDay() + 6) % 7; // Mon = 0
    const out = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - dow + i);
      const iso = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
      out.push({ idx: i, iso, today: i === dow });
    }
    return out;
  }

  /* Blocks for one item: [{from,to,state}] covering 0–1440 */
  _blocksOf(item) {
    const slots = (item.timeslots || []).map((t) => ({
      from: toMin(t.start),
      to: t.stop ? (toMin(t.stop) === 0 ? 1440 : toMin(t.stop)) : null,
      state: this._stateOfActions(t.actions || []),
    })).sort((a, b) => a.from - b.from);
    // Fill gaps with the default state so the bar always covers the day.
    const out = [];
    let cur = 0;
    for (const s of slots) {
      if (s.from > cur) out.push({ from: cur, to: s.from, state: this._defaultState });
      const to = s.to === null ? 1440 : s.to;
      out.push({ from: s.from, to, state: s.state });
      cur = to;
    }
    if (cur < 1440) out.push({ from: cur, to: 1440, state: this._defaultState });
    return this._merge(out);
  }

  _merge(blocks) {
    const out = [];
    for (const b of blocks) {
      if (b.to <= b.from) continue;
      const last = out[out.length - 1];
      if (last && last.state === b.state && last.to === b.from) last.to = b.to; else out.push(Object.assign({}, b));
    }
    return out;
  }

  _stateOfActions(actions) {
    const a = actions[0] || {};
    const svc = a.service || a.action || '';
    if (this._config.kind === 'select_preset') {
      const o = (a.service_data && a.service_data.option) || (a.data && a.data.option);
      return this._states[o] ? o : this._defaultState;
    }
    if (this._config.kind === 'climate_preset') {
      const p = (a.service_data && a.service_data.preset_mode) || (a.data && a.data.preset_mode);
      return this._states[p] ? p : this._defaultState;
    }
    return svc.endsWith('turn_on') ? 'on' : 'off';
  }

  _actionFor(state) {
    const e = this._config.entity;
    const domain = e.split('.')[0];
    if (this._config.kind === 'select_preset') {
      return { service: 'input_select.select_option', entity_id: e, service_data: { option: state } };
    }
    if (this._config.kind === 'climate_preset') {
      return { service: 'climate.set_preset_mode', entity_id: e, service_data: { preset_mode: state } };
    }
    return { service: domain + (state === 'on' ? '.turn_on' : '.turn_off'), entity_id: e, service_data: {} };
  }

  /* Which enabled item applies on day index d, holiday flag h */
  _itemFor(d, h) {
    const key = d + ':' + (h ? 1 : 0);
    return this._items.find((i) => i._enabled && cellsFor(i.weekdays).has(key)) || null;
  }

  _todayBlocks() {
    const days = this._weekDates();
    const t = days.find((x) => x.today);
    const it = this._itemFor(t.idx, this._holidays[t.iso]);
    return it ? this._blocksOf(it) : [{ from: 0, to: 1440, state: this._defaultState }];
  }

  /* ----- saving ----- */
  _timeslotsFrom(blocks) {
    return blocks.filter((b) => b.state !== 'none').map((b) => ({ start: toHms(b.from), stop: toHms(b.to), actions: [this._actionFor(b.state)] }));
  }

  async _save() {
    const ed = this._edit;
    const weekdays = this._draftWeekdays();
    if (!weekdays.length) { this._toast('Pick at least one day'); return; }
    if (!ed.blocks.some((b) => b.state !== 'none')) { this._toast('Add at least one On or Off block'); return; }
    const data = {
      weekdays,
      timeslots: this._timeslotsFrom(ed.blocks),
      repeat_type: 'repeat',
      name: (this._config.title || this._friendly()) + ' – ' + describeDays(weekdays),
      tags: [this._config.tag],
    };
    try {
      if (ed.entity) await this._hass.callService('scheduler', 'edit', Object.assign({ entity_id: ed.entity }, data));
      else await this._hass.callService('scheduler', 'add', data);
      this._screen = 'list';
      this._edit = null;
      setTimeout(() => this._afterChange(), 800);
      this._render();
    } catch (err) {
      this._toast('Save failed: ' + (err && err.message ? err.message : err));
    }
  }

  async _delete() {
    const ed = this._edit;
    if (ed.entity) {
      if (!ed.confirmDelete) { ed.confirmDelete = true; this._render(); return; }
      try { await this._hass.callService('scheduler', 'remove', { entity_id: ed.entity }); }
      catch (err) { this._toast('Delete failed'); return; }
    }
    this._screen = 'list';
    this._edit = null;
    setTimeout(() => this._afterChange(), 800);
    this._render();
  }

  async _toggle(item) {
    const svc = item._enabled ? 'turn_off' : 'turn_on';
    try {
      await this._hass.callService('switch', svc, {}, { entity_id: item._entity });
      setTimeout(() => this._afterChange(true), 800);
    } catch (err) { this._toast('Could not switch the schedule'); }
  }

  /* Keep the fallback schedule in step: it covers every day no enabled schedule covers. */
  async _afterChange(applyNow) {
    await this._load();
    if (this._noneMode) {
      for (const x of [this._default].concat(this._extraDefaults || []).filter(Boolean)) {
        try { await this._hass.callService('scheduler', 'remove', { entity_id: x._entity }); } catch (err) { /* ignore */ }
      }
      return;
    }
    const covered = new Set();
    for (const i of this._items) if (i._enabled) for (const c of cellsFor(i.weekdays)) covered.add(c);
    const uncovered = new Set([...allCells()].filter((c) => !covered.has(c)));
    const weekdays = cellsToWeekdays(uncovered);
    const dtag = this._config.tag + '-default';
    const data = {
      weekdays,
      timeslots: [{ start: '00:00:00', actions: [this._actionFor(this._defaultState)] }],
      repeat_type: 'repeat',
      name: (this._config.title || this._friendly()) + ' – default (' + this._states[this._defaultState].label + ')',
      tags: [dtag],
    };
    try {
      for (const x of this._extraDefaults || []) await this._hass.callService('scheduler', 'remove', { entity_id: x._entity });
      if (!weekdays.length) {
        if (this._default) await this._hass.callService('scheduler', 'remove', { entity_id: this._default._entity });
      } else if (this._default) {
        if (JSON.stringify(this._default.weekdays) !== JSON.stringify(weekdays)) {
          await this._hass.callService('scheduler', 'edit', Object.assign({ entity_id: this._default._entity }, data));
        }
      } else {
        await this._hass.callService('scheduler', 'add', data);
      }
      // If today is now uncovered, apply the default straight away.
      if (applyNow) {
        const t = this._weekDates().find((x) => x.today);
        if (uncovered.has(t.idx + ':' + (this._holidays[t.iso] ? 1 : 0))) {
          const a = this._actionFor(this._defaultState);
          const [dom, svc] = a.service.split('.');
          await this._hass.callService(dom, svc, a.service_data, { entity_id: a.entity_id });
        }
      }
    } catch (err) { /* fallback is best effort */ }
  }

  _friendly() {
    const s = this._hass && this._hass.states[this._config.entity];
    return (s && s.attributes.friendly_name) || this._config.entity;
  }

  _toast(msg) {
    const ev = new Event('hass-notification', { bubbles: true, composed: true });
    ev.detail = { message: msg };
    this.dispatchEvent(ev);
  }

  /* ----- editing ----- */
  _openEdit(item) {
    if (item) {
      this._edit = {
        entity: item._entity,
        weekdays: (item.weekdays || []).slice(),
        blocks: this._blocksOf(item),
        sel: 0,
      };
      const firstNonDefault = this._edit.blocks.findIndex((b) => b.state !== this._defaultState);
      this._edit.sel = firstNonDefault >= 0 ? firstNonDefault : 0;
    } else {
      const free = this._freeCells(null);
      this._edit = {
        entity: null,
        weekdays: cellsToWeekdays(free),
        blocks: [{ from: 0, to: 1440, state: this._defaultState }],
        sel: 0,
      };
    }
    this._screen = 'edit';
    this._render();
  }

  _freeCells(exceptEntity) {
    const used = new Set();
    for (const i of this._items) if (i._entity !== exceptEntity) for (const c of cellsFor(i.weekdays)) used.add(c);
    return new Set([...allCells()].filter((c) => !used.has(c)));
  }

  _draftWeekdays() { return this._edit.weekdays.slice(); }

  /* ----- rendering ----- */
  _render() {
    if (!this._config) return;
    const v = this._config.view;
    if (v === 'spacer') {
      this.shadowRoot.innerHTML = '<div style="height:' + (+this._config.bottom_space || 90) + 'px"></div>';
      return;
    }
    if ((v === 'today' || v === 'today_large') && this._config.hide_if_empty !== false && !this._items.length) {
      this.shadowRoot.innerHTML = '';
      this.style.display = 'none';
      return;
    }
    this.style.display = '';
    let body;
    if (v === 'today') body = this._renderToday();
    else if (v === 'today_large') body = this._renderTodayLarge();
    else if (this._screen === 'edit' && this._edit) body = this._renderEdit();
    else body = this._renderList();
    const pad = this._config.bottom_space ? '<div style="height:' + (+this._config.bottom_space) + 'px"></div>' : '';
    this.shadowRoot.innerHTML = '<style>' + STYLES + '</style>' + body + pad;
    this._bind();
  }

  _bar(blocks, opts) {
    const o = opts || {};
    return '<div class="bar' + (o.cls ? ' ' + o.cls : '') + '">' + blocks.map((b) => {
      const st = this._states[b.state] || this._states[this._defaultState];
      return '<div style="flex:' + (b.to - b.from) + ';background:' + st.bg + '"></div>';
    }).join('') + (o.now !== undefined ? '<div class="now" style="left:' + (o.now / 1440 * 100) + '%"></div>' : '') + '</div>';
  }

  _summary(blocks) {
    const on = blocks.filter((b) => b.state !== this._defaultState && b.state !== 'none');
    if (!on.length) return this._noneMode ? 'No changes' : this._states[this._defaultState].label + ' all day';
    return on.map((b) => this._states[b.state].label + ' ' + fmt(b.from) + '–' + fmt(b.to)).join(', ');
  }

  _nowMin() { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); }

  _renderToday() {
    const blocks = this._todayBlocks();
    if (this._attached) return '<div class="att" aria-hidden="true">' + this._bar(blocks, { cls: 'thin', now: this._nowMin() }) + '</div>';
    if (this._config.show_text === false) return '<div class="today">' + this._bar(blocks, { cls: 'thin', now: this._nowMin() }) + '</div>';
    return '<div class="today">' + this._bar(blocks, { cls: 'thin', now: this._nowMin() })
      + '<span class="todaytext">Today · ' + esc(this._summary(blocks)) + '</span></div>';
  }

  _renderTodayLarge() {
    const days = this._weekDates();
    const t = days.find((x) => x.today);
    const it = this._itemFor(t.idx, this._holidays[t.iso]);
    const blocks = it ? this._blocksOf(it) : [{ from: 0, to: 1440, state: this._defaultState }];
    const segs = blocks.map((b) => {
      const st = this._states[b.state];
      const len = b.to - b.from;
      return '<div style="flex:' + len + ';background:' + st.bg + '" title="' + st.label + ' ' + fmt(b.from) + '–' + fmt(b.to) + '"></div>';
    }).join('');
    const now = this._nowMin();
    return '<ha-card><div class="wrap"><div class="panel">'
      + '<div class="selrow"><b>Today · ' + DAY_FULL[t.idx] + '</b><span class="sub">' + esc(it ? describeDays(it.weekdays) + ' schedule' : 'No schedule · ' + this._states[this._defaultState].label) + '</span></div>'
      + '<div class="lbar"><div class="lsegs">' + segs + '</div><div class="now" style="left:' + (now / 1440 * 100) + '%"></div></div>'
      + '<div class="scale abs"><span style="left:0">00</span><span style="left:25%">06</span><span style="left:50%">12</span><span style="left:75%">18</span><span style="right:0">24</span></div>'
      + '</div></div></ha-card>';
  }

  _headerText() {
    const src = this._config.kind === 'select_preset' ? (this._config.preset_entity || '') : this._config.entity;
    const s = this._hass && src && this._hass.states[src];
    if (this._config.kind !== 'switch' && s) {
      const parts = Object.keys(this._states).map((p) => {
        const pt = s.attributes.preset_temperatures || {};
        const t = pt[p + '_temp'] !== undefined ? pt[p + '_temp'] : s.attributes[p + '_temp'];
        return t !== undefined && t !== null ? this._states[p].label + ' ' + t + '°' : null;
      }).filter(Boolean);
      if (parts.length) return parts.join(' · ');
    }
    const now = this._nowMin();
    const blk = this._todayBlocks().find((b) => b.from <= now && now < b.to);
    if (!blk) return '';
    if (blk.state === 'none') {
      if (!this._items.length) return 'No schedule';
      const nxt = this._todayBlocks().find((b) => b.from >= now && b.state !== 'none');
      return nxt ? 'Next: ' + this._states[nxt.state].label + ' at ' + fmt(nxt.from) : 'Nothing scheduled for the rest of today';
    }
    return this._states[blk.state].label + (blk.to >= 1440 ? ' for the rest of today' : ' until ' + fmt(blk.to));
  }

  _renderList() {
    const days = this._weekDates();
    const keyLabels = Object.keys(this._states).map((k) => '<span class="key"><i style="background:' + this._states[k].bg + '"></i>' + this._states[k].label + '</span>').join('');
    const week = days.map((d) => {
      const it = this._itemFor(d.idx, this._holidays[d.iso]);
      const blocks = it ? this._blocksOf(it) : [{ from: 0, to: 1440, state: this._defaultState }];
      return '<div class="wrow"><span class="wday' + (d.today ? ' tday' : '') + '">' + DAY_ABBR[d.idx] + (this._holidays[d.iso] ? '*' : '') + '</span>'
        + this._bar(blocks, { cls: d.today ? 'tbar' : '' }) + '</div>';
    }).join('');
    const hol = days.some((d) => this._holidays[d.iso]) ? '<span class="foot">* bank holiday or day off: uses the weekend plan</span>' : '';
    const rows = this._items.map((i, n) => '<div class="srow">'
      + '<button class="sopen" data-open="' + n + '"><span class="sdays">' + esc(describeDays(i.weekdays)) + '</span><span class="stimes">' + esc(this._summary(this._blocksOf(i))) + '</span></button>'
      + '<button class="tog' + (i._enabled ? ' on' : '') + '" data-tog="' + n + '" role="switch" aria-checked="' + (i._enabled ? 'true' : 'false') + '" aria-label="' + esc(describeDays(i.weekdays)) + ' schedule"><span></span></button>'
      + '</div>').join('') || '<div class="empty">No schedules yet. Tap + Add.</div>';
    const full = this._freeCells(null).size === 0;
    return '<ha-card><div class="wrap">'
      + (this._config.title ? '<div class="head"><div class="h1">' + esc(this._config.title) + '</div><div class="sub">' + esc(this._headerText()) + '</div></div>' : '<div class="sub">' + esc(this._headerText()) + '</div>')
      + (this._error ? '<div class="err">' + esc(this._error) + '</div>' : '')
      + '<div class="panel"><span class="ptitle">This week</span>' + week
      + '<div class="scale"><span>00</span><span>06</span><span>12</span><span>18</span><span>24</span></div>'
      + '<div class="keys">' + keyLabels + '</div>' + hol + '</div>'
      + '<div class="panel list"><div class="lhead"><span class="caps">Schedules</span>'
      + '<button class="add" data-add="1"' + (full ? ' disabled title="Every day already has a schedule"' : '') + '>+ Add</button></div>' + rows + '</div>'
      + '<span class="foot">' + (this._noneMode ? 'Days without a schedule are left alone.' : 'A day switched off stays ' + (this._config.kind !== 'switch' ? 'on ' + esc(this._states[this._defaultState].label) : esc(this._states[this._defaultState].label.toLowerCase())) + ' all day.') + ' Tap a schedule to change its days or times.</span>'
      + '</div></ha-card>';
  }

  _renderEdit() {
    const ed = this._edit;
    const free = this._freeCells(ed.entity);
    const mine = cellsFor(ed.weekdays);
    const quick = [['workday', 'Workdays'], ['weekend', 'Weekends + bank hols']].map((q) => {
      const cells = cellsFor([q[0]]);
      const ok = [...cells].every((c) => free.has(c));
      const on = ed.weekdays.length === 1 && ed.weekdays[0] === q[0];
      return '<button class="chip q' + (on ? ' sel' : '') + '" data-quick="' + q[0] + '"' + (ok ? '' : ' disabled') + '>' + q[1] + '</button>';
    }).join('');
    const dayBtns = DAYS.map((d, i) => {
      const dayCells = cellsFor([d]);
      const ok = [...dayCells].every((c) => free.has(c) || mine.has(c));
      const fullyFree = [...dayCells].every((c) => free.has(c));
      const on = mine.has(i + ':0') || mine.has(i + ':1');
      return '<button class="day' + (on ? ' sel' : '') + (!fullyFree && !on ? ' used' : '') + '" data-day="' + i + '" aria-pressed="' + on + '" aria-label="' + DAY_FULL[i] + '"' + (ok || on ? '' : ' disabled') + '>' + DAY_SHORT[i] + '</button>';
    }).join('');
    const blocks = ed.blocks;
    const segs = blocks.map((b, i) => {
      const st = this._states[b.state];
      const len = b.to - b.from;
      const txt = '';
      return '<button class="seg' + (i === ed.sel ? ' sel' : '') + '" data-seg="' + i + '" style="flex:' + len + ';background:' + st.bg + ';color:' + st.fg + '" aria-label="' + st.label + ' ' + fmt(b.from) + ' to ' + fmt(b.to) + '">' + txt + '</button>';
    }).join('');
    const handles = blocks.slice(0, -1).map((b, k) => '<button class="handle" data-handle="' + k + '" style="left:' + (b.to / 1440 * 100) + '%" aria-label="Drag to change ' + fmt(b.to) + '"><span></span></button>').join('');
    const cur = blocks[ed.sel] || blocks[0];
    const acts = Object.keys(this._states).map((k) => {
      const st = this._states[k];
      const on = cur.state === k;
      return '<button class="act' + (on ? ' sel' : '') + '" data-act="' + k + '" style="' + (on ? 'background:' + st.strong + ';border-color:' + st.strong + ';color:' + st.fg : '') + '">' + st.label + '</button>';
    }).join('');
    const nActs = Object.keys(this._states).length;
    return '<ha-card><div class="wrap">'
      + '<div class="head row"><button class="back" data-back="1" aria-label="Back"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 6-6 6 6 6"></path></svg></button>'
      + '<div style="flex:1;min-width:0"><div class="h1">' + esc(this._config.title || this._friendly()) + '</div><div class="sub">' + esc(describeDays(ed.weekdays)) + '</div></div>'
      + '<button class="save small" data-save="1">Save</button></div>'
      + '<div class="panel"><span class="ptitle">Days</span><div class="quick">' + quick + '</div><div class="days">' + dayBtns + '</div>'
      + '<span class="foot">Greyed days are in another schedule. Bank holidays follow the weekend plan.</span></div>'
      + '<div class="panel"><span class="ptitle">Day plan · tap a block, drag the edges</span>'
      + '<div class="plan"><div class="segs">' + segs + '</div>' + handles + '</div>'
      + '<div class="scale abs"><span style="left:0">00</span><span style="left:25%">06</span><span style="left:50%">12</span><span style="left:75%">18</span><span style="right:0">24</span></div>'
      + '<div class="selbox"><div class="selrow"><b>Selected block</b><span class="seltime"><input type="time" step="900" data-from value="' + fmt(cur.from) + '"' + (ed.sel === 0 ? ' disabled' : '') + '>–<input type="time" step="900" data-to value="' + (cur.to >= 1440 ? '23:59' : fmt(cur.to)) + '"' + (ed.sel === blocks.length - 1 ? ' disabled' : '') + '></span></div>'
      + '<div class="acts" style="grid-template-columns:repeat(' + nActs + ',minmax(0,1fr))">' + acts + '</div>'
      + '<div class="pair"><button class="ghost" data-split="1">Split block</button><button class="ghost" data-merge="1">Merge with next</button></div></div></div>'
      + '<div class="pair bottom"><button class="del" data-del="1">' + (ed.entity ? (ed.confirmDelete ? 'Tap again to delete' : 'Delete') : 'Cancel') + '</button><button class="save" data-save="1">Save</button></div>'
      + '</div></ha-card>';
  }

  _bind() {
    const r = this.shadowRoot;
    const on = (sel, ev, fn) => r.querySelectorAll(sel).forEach((el) => el.addEventListener(ev, fn));
    on('[data-open]', 'click', (e) => this._openEdit(this._items[+e.currentTarget.dataset.open]));
    on('[data-tog]', 'click', (e) => this._toggle(this._items[+e.currentTarget.dataset.tog]));
    on('[data-add]', 'click', () => this._openEdit(null));
    if (this._screen !== 'edit' || !this._edit) return;
    const ed = this._edit;
    on('[data-back]', 'click', () => { this._screen = 'list'; this._edit = null; this._render(); });
    on('[data-save]', 'click', () => this._save());
    on('[data-del]', 'click', () => this._delete());
    on('[data-quick]', 'click', (e) => { ed.weekdays = [e.currentTarget.dataset.quick]; this._render(); });
    on('[data-day]', 'click', (e) => {
      const i = +e.currentTarget.dataset.day;
      // Switching to single days: expand workday/weekend/daily into plain days first.
      let days = new Set();
      for (const w of ed.weekdays) {
        if (DAYS.includes(w)) days.add(DAYS.indexOf(w));
        else for (const c of cellsFor([w])) { const [d, h] = c.split(':'); if (h === '0') days.add(+d); }
      }
      if (days.has(i)) days.delete(i); else days.add(i);
      ed.weekdays = [...days].sort().map((d) => DAYS[d]);
      this._render();
    });
    on('[data-seg]', 'click', (e) => { ed.sel = +e.currentTarget.dataset.seg; this._render(); });
    on('[data-act]', 'click', (e) => {
      ed.blocks[ed.sel].state = e.currentTarget.dataset.act;
      const before = ed.blocks[ed.sel].from;
      ed.blocks = this._merge(ed.blocks);
      ed.sel = Math.max(0, ed.blocks.findIndex((b) => b.from <= before && before < b.to));
      this._render();
    });
    on('[data-split]', 'click', () => {
      const b = ed.blocks[ed.sel];
      if (b.to - b.from < STEP * 2) return;
      const mid = b.from + Math.round((b.to - b.from) / 2 / STEP) * STEP;
      const other = b.state === 'none' ? Object.keys(this._states)[0] : Object.keys(this._states).find((k) => k !== b.state && k !== 'none') || Object.keys(this._states).find((k) => k !== b.state);
      ed.blocks.splice(ed.sel, 1, { from: b.from, to: mid, state: b.state }, { from: mid, to: b.to, state: other });
      ed.sel += 1;
      this._render();
    });
    on('[data-merge]', 'click', () => {
      if (ed.sel >= ed.blocks.length - 1) return;
      const b = ed.blocks[ed.sel], n = ed.blocks[ed.sel + 1];
      ed.blocks.splice(ed.sel, 2, { from: b.from, to: n.to, state: b.state });
      ed.blocks = this._merge(ed.blocks);
      this._render();
    });
    on('[data-from]', 'change', (e) => this._setEdge(ed.sel - 1, toMin(e.currentTarget.value)));
    on('[data-to]', 'change', (e) => this._setEdge(ed.sel, toMin(e.currentTarget.value)));
    // Dragging the edges between blocks.
    r.querySelectorAll('[data-handle]').forEach((h) => {
      const k = +h.dataset.handle;
      h.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        h.setPointerCapture(e.pointerId);
        h.classList.add('drag');
        this._drag = { k, rect: r.querySelector('.plan').getBoundingClientRect() };
      });
      h.addEventListener('pointermove', (e) => {
        if (!this._drag || this._drag.k !== k) return;
        const rect = this._drag.rect;
        const m = Math.round(((e.clientX - rect.left) / rect.width) * 1440 / STEP) * STEP;
        if (this._setEdge(k, m, true)) {
          // Light update during drag: move the handle and resize the two blocks.
          const segs = r.querySelectorAll('.seg');
          segs[k].style.flex = ed.blocks[k].to - ed.blocks[k].from;
          segs[k + 1].style.flex = ed.blocks[k + 1].to - ed.blocks[k + 1].from;
          h.style.left = (ed.blocks[k].to / 1440 * 100) + '%';
          h.setAttribute('data-time', fmt(ed.blocks[k].to));
        }
      });
      const end = () => {
        if (!this._drag) return;
        this._drag = null;
        ed.sel = k + 1;
        this._render();
      };
      h.addEventListener('pointerup', end);
      h.addEventListener('pointercancel', end);
    });
  }

  /* Move the edge after block k to minute m. Returns true if it changed. */
  _setEdge(k, m, quiet) {
    const ed = this._edit;
    if (k < 0 || k >= ed.blocks.length - 1 || m === null || isNaN(m)) return false;
    if (m === 1439) m = 1440;
    const lo = ed.blocks[k].from + STEP, hi = ed.blocks[k + 1].to - STEP;
    m = Math.max(lo, Math.min(hi, Math.round(m / STEP) * STEP));
    if (m === ed.blocks[k].to) { if (!quiet) this._render(); return false; }
    ed.blocks[k].to = m;
    ed.blocks[k + 1].from = m;
    if (!quiet) this._render();
    return true;
  }
}

const STYLES = `
:host{display:block}
ha-card{display:block}
ha-card{background:var(--swc-sheet,transparent);border:0;box-shadow:none;border-radius:var(--ha-card-border-radius,18px);overflow:hidden}
.wrap{display:flex;flex-direction:column;gap:12px;padding:12px;font-family:var(--paper-font-body1_-_font-family,inherit);color:var(--primary-text-color,#1F2328)}
.head{display:flex;flex-direction:column;gap:2px}
.head.row{flex-direction:row;align-items:center;gap:12px}
.head.row .h1{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.h1{font-size:20px;font-weight:700}
.sub,.foot,.stimes,.scale,.keys,.todaytext{color:var(--secondary-text-color,#5B6270)}
.sub{font-size:13px}
.foot{font-size:12px;padding:0 4px}
.err{font-size:13px;color:var(--error-color,#A61B1B)}
.panel{background:var(--swc-panel,color-mix(in srgb,var(--primary-text-color,#1F2328) 7%,transparent));border-radius:18px;padding:14px 16px;display:flex;flex-direction:column;gap:6px}
.ptitle{font-size:14px;font-weight:600;margin-bottom:4px}
.wrow{display:flex;align-items:center;gap:10px}
.wday{width:34px;font-size:12px;font-weight:500;color:var(--secondary-text-color,#5B6270)}
.wday.tday{font-weight:700;color:var(--primary-text-color,#1F2328)}
.bar{position:relative;flex:1;display:flex;height:18px;border-radius:5px;overflow:hidden}
.bar.tbar{outline:2px solid var(--primary-text-color,#1F2328);outline-offset:1px;overflow:visible}
.bar.tbar>div:first-child{border-radius:5px 0 0 5px}.bar.tbar>div:last-child{border-radius:0 5px 5px 0}
.bar.thin{flex:none;height:8px;border-radius:4px;overflow:visible}
.now{position:absolute;top:-3px;bottom:-3px;width:2px;margin-left:-1px;background:var(--primary-text-color,#1F2328);border-radius:1px}
.scale{display:flex;justify-content:space-between;font-size:11px;padding-left:44px;margin-top:2px}
.scale.abs{position:relative;height:14px;padding:0}
.scale.abs span{position:absolute}
.keys{display:flex;gap:14px;font-size:12px;margin-top:4px}
.key i{display:inline-block;width:12px;height:10px;border-radius:2px;margin-right:4px;vertical-align:middle}
.list{padding:6px 16px 8px;gap:0}
.lhead{display:flex;align-items:center;justify-content:space-between;margin:8px 0 4px}
.caps{font-size:13px;font-weight:600;color:var(--secondary-text-color,#5B6270);text-transform:uppercase;letter-spacing:.04em}
button{font:inherit;cursor:pointer}
button:disabled{cursor:default;opacity:.45}
.add{min-height:32px;padding:0 12px;border:1px solid var(--divider-color,#D5D9DE);border-radius:16px;background:var(--card-background-color,#fff);color:var(--primary-text-color,#1F2328);font-size:13px;font-weight:600}
.srow{display:flex;align-items:center;gap:12px;min-height:56px;border-top:1px solid var(--divider-color,#EEF0F2)}
.sopen{flex:1;display:flex;flex-direction:column;gap:2px;text-align:left;background:none;border:0;padding:8px 0;color:var(--primary-text-color,#1F2328)}
.sdays{font-size:15px;font-weight:600}
.stimes{font-size:12px}
.empty{font-size:13px;padding:12px 0;color:var(--secondary-text-color,#5B6270);border-top:1px solid var(--divider-color,#EEF0F2)}
.tog{width:52px;height:32px;border:0;border-radius:16px;background:#C5CAD1;position:relative;padding:0;flex:none}
.tog span{position:absolute;top:4px;left:4px;width:24px;height:24px;border-radius:12px;background:#fff;transition:left .15s}
.tog.on{background:var(--primary-color,#1C5FA8)}.tog.on span{left:24px}
.quick{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}
.days{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:6px;margin-top:4px}
.chip,.day{min-height:40px;border:1px solid var(--divider-color,#D5D9DE);border-radius:22px;background:var(--card-background-color,#fff);color:var(--primary-text-color,#1F2328);font-size:13px;font-weight:600;padding:0 6px}
.day{height:44px;padding:0}
.day.used{border-style:dashed}
.chip.sel,.day.sel{background:var(--primary-text-color,#1F2328);color:var(--card-background-color,#fff);border-color:var(--primary-text-color,#1F2328)}
.plan{position:relative;height:52px;touch-action:none;margin:0 2px}
.segs{position:absolute;left:0;right:0;top:4px;height:44px;display:flex;gap:2px;border-radius:10px;overflow:hidden}
.seg{min-width:0;border:0;padding:0;font-size:11px;font-weight:600;white-space:nowrap;overflow:hidden}
.seg.sel{outline:3px solid var(--primary-text-color,#1F2328);outline-offset:-3px}
.handle{position:absolute;top:0;width:36px;height:52px;margin-left:-18px;border:0;padding:0;background:transparent;touch-action:none;cursor:ew-resize;display:flex;align-items:center;justify-content:center}
.handle span{width:6px;height:30px;border-radius:3px;background:var(--primary-text-color,#1F2328);box-shadow:0 0 0 2px var(--card-background-color,#fff)}
.handle.drag span{background:var(--primary-color,#1C5FA8)}
.handle.drag::after{content:attr(data-time);position:absolute;top:-24px;font-size:12px;font-weight:700;background:var(--primary-text-color,#1F2328);color:var(--card-background-color,#fff);padding:2px 6px;border-radius:6px}
.selbox{border-top:1px solid var(--divider-color,#EEF0F2);padding-top:10px;margin-top:4px;display:flex;flex-direction:column;gap:10px}
.selrow{display:flex;justify-content:space-between;align-items:center;font-size:14px;gap:8px;flex-wrap:wrap}
.seltime{display:flex;align-items:center;gap:6px;color:var(--secondary-text-color,#5B6270);flex:1 1 220px;min-width:0}
.seltime input{flex:1;min-width:0;width:0;font:inherit;font-size:13px;border:1px solid var(--divider-color,#D5D9DE);border-radius:8px;padding:4px 6px;background:var(--card-background-color,#fff);color:var(--primary-text-color,#1F2328)}
.acts{display:grid;gap:6px}
.act{min-height:44px;border:1px solid var(--divider-color,#D5D9DE);border-radius:12px;background:var(--card-background-color,#fff);color:var(--primary-text-color,#1F2328);font-size:13px;font-weight:600}
.pair{display:flex;gap:8px}
.ghost{flex:1;min-height:40px;border:1px solid var(--divider-color,#D5D9DE);border-radius:20px;background:var(--card-background-color,#fff);color:var(--primary-text-color,#1F2328);font-size:13px;font-weight:600}
.bottom{margin-top:4px}
.del{flex:1;min-height:52px;border:1px solid var(--divider-color,#D5D9DE);border-radius:26px;background:var(--card-background-color,#fff);color:var(--error-color,#A61B1B);font-size:15px;font-weight:600}
.save{flex:2;min-height:52px;border:0;border-radius:26px;background:var(--primary-text-color,#1F2328);color:var(--card-background-color,#fff);font-size:15px;font-weight:600}
.save.small{flex:none;min-height:40px;padding:0 18px;border-radius:20px;font-size:14px}
.back{width:44px;height:44px;border-radius:22px;border:0;background:var(--swc-panel,color-mix(in srgb,var(--primary-text-color,#1F2328) 7%,transparent));color:var(--primary-text-color,#1F2328);display:flex;align-items:center;justify-content:center;padding:0;flex:none}
.lbar{position:relative}
.lsegs{display:flex;height:28px;border-radius:8px;overflow:hidden;font-size:11px;font-weight:600;text-align:center;line-height:28px}
.today{display:flex;flex-direction:column;gap:6px;padding:4px 14px 8px}
.todaytext{font-size:12px}
:host([attached]){position:relative;z-index:1;pointer-events:none}
.att{position:absolute;left:var(--swc-attached-inset,22px);right:var(--swc-attached-inset,22px);top:calc(-5px - var(--ha-section-grid-row-gap,var(--row-gap,8px)) - var(--swc-attached-offset,8px))}
.att .bar.thin{height:5px;border-radius:3px}
.att .bar.thin>div:first-child{border-radius:3px 0 0 3px}.att .bar.thin>div:nth-last-child(2){border-radius:0 3px 3px 0}
.att .bar.thin>div:only-of-type,.att .bar.thin>div:first-child:nth-last-child(2){border-radius:3px}
`;

if (!customElements.get('schedule-week-card')) {
  customElements.define('schedule-week-card', ScheduleWeekCard);
  window.customCards = window.customCards || [];
  window.customCards.push({
    type: 'schedule-week-card',
    name: 'Schedule Week Card',
    description: 'Week view and drag-to-edit day plan for Scheduler schedules (on/off or heating presets).',
  });
  console.info('%c SCHEDULE-WEEK-CARD %c ' + SWC_VERSION + ' ', 'background:#1F2328;color:#fff', 'background:#F5C04A;color:#1F2328');
}

