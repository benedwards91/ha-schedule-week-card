/*
 * Schedule Week Card for Home Assistant
 * A week view and drag-to-edit day plan on top of the Scheduler component
 * (nielsfaber/scheduler-component). The card is only the screen: schedules are
 * stored and run by Scheduler, so they keep working without this card.
 *
 * Plain web component, no outside libraries.
 */
const SWC_VERSION = '0.4.2';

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

/* ---------- days and priority ----------
 * A schedule's days are one of: ['workday'], ['weekend'], ['daily'], plain days
 * (['mon','tue']) or one "day group" (['binary_sensor.xxx'], see _groups).
 *
 * Schedules may share days: the one higher in the list wins. Scheduler has no idea of
 * priority, so each schedule is given the days and conditions that are left over by the
 * ones above it (_plan). They track their conditions, so Scheduler itself moves from one
 * to the other when the day changes, without this card being open.
 *
 * What the card needs to remember is kept in tags, because Scheduler 3.3.9 removes and
 * re-creates an entity when its name changes:
 *   name:At home    the schedule's own name
 *   days:workday    the days chosen on the card
 *   order:2         its place in the list
 */
const NAME_TAG = 'name:', DAYS_TAG = 'days:', ORDER_TAG = 'order:';
const OWN_TAGS = [NAME_TAG, DAYS_TAG, ORDER_TAG];
const WORKDAY = 'binary_sensor.workday_sensor';   // the entity Scheduler itself uses
function tagValue(item, prefix) { const t = (item.tags || []).find((x) => x.startsWith(prefix)); return t ? t.slice(prefix.length) : ''; }
function customName(item) { return tagValue(item, NAME_TAG); }
function daysOf(item) { const t = tagValue(item, DAYS_TAG); return t ? t.split(',') : (item.weekdays || []).slice(); }
function isGroup(days) { return days.length === 1 && days[0].includes('.'); }
function plainDays(days) { return days.map((d) => DAYS.indexOf(d)).filter((i) => i >= 0).sort(); }
/* Order for schedules that have never been moved: the most particular first. */
function rank(item) {
  const o = tagValue(item, ORDER_TAG), d = daysOf(item);
  return o !== '' ? +o : (d[0] === 'daily' || d.length === 7 ? 1003 : d[0] === 'weekend' ? 1002 : d[0] === 'workday' ? 1001 : 1000);
}

/* ---------- days off ----------
 * A list of dates kept in one or more input_text helpers (Home Assistant allows 255
 * characters in each, about 18 bookings), as "261224-270102 270215": from-until, or a
 * single day, yymmdd. "270215-270219+dw": people d and w are not off (see `people:`), so
 * without letters everyone is. In the code: [['2026-12-24', '2027-01-02', ''], …], sorted.
 */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function isoOf(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function dateOf(iso) { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); }
function addDays(iso, n) { const d = dateOf(iso); d.setDate(d.getDate() + n); return isoOf(d); }
function parseDaysOff(text) {
  const iso = (t) => '20' + t.slice(0, 2) + '-' + t.slice(2, 4) + '-' + t.slice(4, 6);
  return String(text || '').split(' ').filter((t) => /^\d{6}(-\d{6})?(\+[a-z]+)?$/.test(t))
    .map((t) => { const [d, o] = t.split('+'), p = d.split('-'); return [iso(p[0]), iso(p[1] || p[0]), o || '']; }).sort((a, b) => (a[0] < b[0] ? -1 : 1));
}
/* Sort, join dates that overlap or follow on (with the same people), and drop what has passed. */
function tidyDaysOff(list, today) {
  const out = [];
  for (const [f, u, o] of list.filter((r) => r[1] >= today).map((r) => r.slice()).sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const last = out[out.length - 1];
    if (last && last[2] === o && f <= addDays(last[1], 1)) { if (u > last[1]) last[1] = u; } else out.push([f, u, o]);
  }
  return out;
}
function formatDaysOff(list) {
  const c = (d) => d.slice(2).replace(/-/g, '');
  return list.map(([f, u, o]) => (f === u ? c(f) : c(f) + '-' + c(u)) + (o ? '+' + o : '')).join(' ');
}
/* Add a booking. On dates it shares with another one, the new one counts, or with combine
   everyone who is off in either of them. */
function addDayOff(list, r, combine) {
  const out = [];
  let rest = [r];
  for (const o of list) {
    if (o[1] < r[0] || o[0] > r[1]) { out.push(o); continue; }
    if (o[0] < r[0]) out.push([o[0], addDays(r[0], -1), o[2]]);
    if (o[1] > r[1]) out.push([addDays(r[1], 1), o[1], o[2]]);
    if (!combine) continue;
    const f = o[0] > r[0] ? o[0] : r[0], u = o[1] < r[1] ? o[1] : r[1];
    out.push([f, u, [...r[2]].filter((x) => o[2].includes(x)).join('')]);
    rest = rest.flatMap((x) => (x[1] < f || x[0] > u ? [x] : [[x[0], addDays(f, -1), x[2]], [addDays(u, 1), x[1], x[2]]].filter((y) => y[0] <= y[1])));
  }
  return out.concat(rest);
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
    this._dialog = null;   // { title, html, buttons, input }
    this._moveTimer = null; // waiting for more taps on the arrows
    this._sources = null;  // schedules offered by Copy from
  }

  static getStubConfig() {
    return { entity: '', kind: 'switch', tag: 'my-schedule', default: 'off' };
  }

  setConfig(config) {
    if (config && config.view === 'spacer') { this._config = Object.assign({}, config); this._states = SWITCH_STATES; this._render(); return; }
    if (config && config.view === 'days_off') {
      const list = [].concat(config.entities || config.entity || []);
      if (!list.length || !list.every((e) => String(e).startsWith('input_text.'))) throw new Error('view: days_off needs entities: one or more input_text');
      this._offEntities = list;
      this._config = Object.assign({}, config); this._states = SWITCH_STATES; this._render(); return;
    }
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
    if (this._config && this._config.view === 'days_off') {
      const sig = isoOf(new Date()) + '#' + this._offEntities.map((e) => (hass.states[e] ? hass.states[e].state : '?')).join('#');
      if (sig !== this._sig) { this._sig = sig; if (!this._range) this._render(); }
      return;
    }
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
    const sig = isoOf(new Date()) + '#' + ents.map((e) => e + '=' + (hass.states[e] && hass.states[e].state) + '@' + (hass.states[e] && hass.states[e].last_updated)).join('|')
      + '#' + (hass.states[this._config.entity] && hass.states[this._config.entity].state)
      + '#' + (hass.states[WORKDAY] && hass.states[WORKDAY].last_updated)
      + '#' + this._groups().map((g) => g.id + hass.states[g.id].last_updated).join();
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
    if (!this._hass || this._loading || this._busy || this._moveTimer) { this._reloadPending = true; return; }
    this._loading = true;
    try {
      const ents = this._scheduleEntities();
      const items = await this._read(ents);
      if (ents.length && !items.length) this._error = 'Could not read the schedules from Scheduler.';
      const dtag = this._config.tag + '-default';
      const defaults = items.filter((i) => (i.tags || []).includes(dtag));
      this._default = defaults[0] || null;
      this._extraDefaults = defaults.slice(1);
      this._items = items.filter((i) => !(i.tags || []).includes(dtag)).sort((a, b) => rank(a) - rank(b));
      await this._loadHolidays();
      if (items.length || !ents.length) this._error = '';
      this._stale = this._config.view === 'week' && await this._outOfStep();
    } catch (err) {
      this._error = 'Could not read the schedules: ' + (err && err.message ? err.message : err);
    }
    this._loading = false;
    if (this._screen === 'list' && !this._dialog) this._render();
    if (this._reloadPending && !this._busy && !this._moveTimer) { this._reloadPending = false; this._load(); }
  }

  /* Full Scheduler items for these entities. */
  async _read(ents) {
    const items = [];
    // A schedule's entity_id comes from its name, so it can't be used as its id.
    // 1) Scheduler's own list command gives every schedule with its entity_id.
    let list = null;
    try { list = await this._hass.callWS({ type: 'scheduler' }); } catch (err) { list = null; }
    for (const e of ents) {
      if (!this._hass.states[e]) continue;
      let it = Array.isArray(list) ? list.find((x) => x.entity_id === e) : null;
      if (it && !it.timeslots) it = null;
      if (!it) {
        // 2) The schedule_id is the entity's unique_id in the entity registry.
        let id = null;
        try { const reg = await this._hass.callWS({ type: 'config/entity_registry/get', entity_id: e }); id = reg && reg.unique_id; } catch (err) { id = null; }
        // 3) Last resort: older random ids match the entity_id.
        if (!id) id = e.replace('switch.schedule_', '');
        try { it = await this._hass.callWS({ type: 'scheduler/item', schedule_id: id }); } catch (err) { it = null; }
      }
      if (it) {
        it = Object.assign({}, it);
        it._entity = e;
        it._enabled = this._hass.states[e].state !== 'off';
        if (!it.tags) it.tags = this._hass.states[e].attributes.tags || [];
        items.push(it);
      }
    }
    return items;
  }

  /* Day groups: binary sensors with a `schedule_days_name` attribute (what the card calls
     it) and a `weekdays` attribute (['mon', …]), on while today is one of those days.
     A group counts on workdays only, so holidays and days off keep the weekend plan.
     With a `days_off_person` attribute (a letter) it also counts on days off that this person
     doesn't have off. `members` (entity IDs) makes a group of other groups: any of them. */
  _groups() {
    const S = (this._hass && this._hass.states) || {};
    return Object.keys(S).filter((e) => e.startsWith('binary_sensor.') && S[e].attributes.schedule_days_name)
      .map((e) => ({ id: e, name: S[e].attributes.schedule_days_name, weekdays: S[e].attributes.weekdays || [], person: S[e].attributes.days_off_person || '', members: S[e].attributes.members || [], sort: S[e].attributes.schedule_days_order || 0 }))
      .sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name));
  }

  _group(id) { return this._groups().find((g) => g.id === id) || null; }

  _describe(days) {
    if (isGroup(days)) { const g = this._groups().find((x) => x.id === days[0]); return g ? g.name : 'Unknown days'; }
    if (days[0] === 'daily' || days.length === 7) return 'Every day';
    if (days[0] === 'workday') return 'Workdays';
    if (days[0] === 'weekend') return 'Weekends + bank holidays';
    const idx = plainDays(days);
    if (idx.join() === '0,1,2,3,4') return 'Mon–Fri';
    return idx.map((i) => DAY_ABBR[i]).join(' · ') || 'No days';
  }

  _label(item) { return customName(item) || this._describe(daysOf(item)); }

  /* Day buttons that belong to these days (for the edit screen). */
  _dayIdx(days) {
    if (isGroup(days)) { const g = this._groups().find((x) => x.id === days[0]); return g ? plainDays(g.weekdays) : []; }
    if (days[0] === 'daily') return [0, 1, 2, 3, 4, 5, 6];
    if (days[0] === 'workday') return [0, 1, 2, 3, 4];
    if (days[0] === 'weekend') return [5, 6];
    return plainDays(days);
  }

  /* Do these days include this date? d comes from _weekDates(). */
  _applies(days, d) {
    const work = d.idx < 5 && !this._isHoliday(d);
    if (days[0] === 'daily') return true;
    if (days[0] === 'workday') return work;
    if (days[0] === 'weekend') return !work;
    if (isGroup(days)) {
      const g = this._group(days[0]), off = this._dayOff(d);
      if (g && g.members.length) return g.members.some((m) => m !== g.id && this._applies([m], d));
      const counts = g && g.person ? d.idx < 5 && !this._holidays[d.iso] && (!off || String(off[2] || '').includes(g.person)) : work;
      return counts && this._dayIdx(days).includes(d.idx);
    }
    return days.includes(DAYS[d.idx]);
  }

  /* The Workday integration's own sensor: it answers check_date. The entity Scheduler
     reads can be a template on top of it (for example with a "day off" switch). */
  _workdayEntity() {
    if (this._config.workday_entity) return this._config.workday_entity;
    const reg = this._hass.entities || {};
    return Object.keys(reg).find((e) => reg[e] && reg[e].platform === 'workday' && e.startsWith('binary_sensor.')) || WORKDAY;
  }

  /* Weekend plan on this date? Bank holidays, plus the sensor's days_off list ([[from, until], …]). */
  _isHoliday(d) { return !!this._holidays[d.iso] || (d.idx < 5 && !!this._dayOff(d)); }

  /* The day-off booking for this date, if any. */
  _dayOff(d) {
    const w = this._hass && this._hass.states[WORKDAY], off = (w && w.attributes.days_off) || [];
    return (Array.isArray(off) && off.find((r) => r[0] <= d.iso && d.iso <= r[1])) || null;
  }

  async _loadHolidays() {
    // Ask the Workday integration about each of the seven days (optional).
    const ent = this._workdayEntity();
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

  /* Today and the six days after it, in Monday to Sunday order: a weekday that has
     already been this week gets next week's date. */
  _weekDates() {
    const now = new Date();
    const dow = (now.getDay() + 6) % 7; // Mon = 0
    const out = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - dow + i + (i < dow ? 7 : 0));
      const iso = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
      out.push({ idx: i, iso, date: d.getDate(), today: i === dow });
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

  /* The schedule that runs on this date: the first one, from the top, that is on. */
  _itemFor(d) { return this._items.find((i) => i._enabled && this._applies(daysOf(i), d)) || null; }

  _todayBlocks() {
    const days = this._weekDates();
    const t = days.find((x) => x.today);
    const it = this._itemFor(t);
    return it ? this._blocksOf(it) : [{ from: 0, to: 1440, state: this._defaultState }];
  }

  /* ----- saving ----- */
  /* Scheduler days and conditions for a schedule, given the days of those above it.
     never = the ones above always cover it. */
  _plan(days, above) {
    const sensor = !!this._hass.states[WORKDAY];
    let on = DAYS.slice(), never = false;
    const cond = {};   // entity -> 'on' | 'off'
    const own = (e) => { const g = this._group(e); return !!(g && (g.person || g.members.length)); };
    const need = (e, v) => { if (cond[e] && cond[e] !== v) never = true; cond[e] = v; };
    const work = (v) => { if (sensor) need(WORKDAY, v); if (v === 'on') on = on.filter((d) => DAYS.indexOf(d) < 5); else if (!sensor) on = on.filter((d) => DAYS.indexOf(d) > 4); };
    if (days[0] === 'workday') work('on');
    else if (days[0] === 'weekend') work('off');
    else if (isGroup(days)) {
      if (!this._hass.states[days[0]]) never = true;   // removed from Home Assistant
      if (own(days[0])) on = on.filter((d) => DAYS.indexOf(d) < 5); else work('on');
      need(days[0], 'on');
    }
    else if (days[0] !== 'daily') on = days.slice();
    for (const a of above) {
      if (a[0] === 'daily') never = true;
      else if (a[0] === 'workday') work('off');
      else if (a[0] === 'weekend') work('on');
      else if (isGroup(a)) { if (!this._hass.states[a[0]]) continue; if (cond[WORKDAY] !== 'off' || own(a[0])) need(a[0], 'off'); }
      else on = on.filter((d) => !a.includes(d));
    }
    if (!on.length) never = true;
    const conditions = never
      ? [{ entity_id: sensor ? WORKDAY : this._config.entity, value: 'never', match_type: 'is' }]
      : Object.keys(cond).map((e) => ({ entity_id: e, value: cond[e], match_type: 'is' }));
    return { never, weekdays: on.length ? on : (plainDays(days).length ? days.slice() : DAYS.slice()), conditions };
  }

  _timeslots(blocks, conditions) {
    const c = conditions.length ? { conditions, condition_type: 'and', track_conditions: true } : {};
    return blocks.filter((b) => b.state !== 'none').map((b) => Object.assign({ start: toHms(b.from), stop: toHms(b.to), actions: [this._actionFor(b.state)] }, c));
  }

  _call(svc, data) { return this._hass.callService('scheduler', svc, data); }
  _switch(item, on) { return this._hass.callService('switch', on ? 'turn_on' : 'turn_off', {}, { entity_id: item._entity }); }
  _wait(ms) { return new Promise((r) => setTimeout(r, ms)); }

  /* Is what Scheduler holds already what we want? */
  _same(item, data) {
    const key = (o) => JSON.stringify([o.weekdays.slice().sort(), (o.tags || []).slice().sort(), (o.timeslots || []).map((t) => [toMin(t.start), t.stop ? toMin(t.stop) : null, this._stateOfActions(t.actions || []),
      (t.conditions || []).map((c) => c.entity_id + c.match_type + c.value).sort(), (t.conditions || []).length ? !!t.track_conditions : false])]);
    return key(item) === key(data);
  }

  /* Day sensors these schedules need that can't be read right now (Home Assistant is still
     starting, or something is broken). Rules worked out without them would be wrong. */
  _notReady() {
    const S = this._hass.states;
    return [WORKDAY].concat(this._items.map((i) => i._days || daysOf(i)).filter(isGroup).map((d) => d[0]))
      .filter((e) => S[e] && !['on', 'off'].includes(S[e].state));
  }

  /* Does Scheduler hold something else than the list on this card asks for? That happens
     after a save that was cut off, a schedule switched outside this card, a removed person,
     or an update of this card. Rooms never saved with 0.4.0 or later are left alone. */
  async _outOfStep() {
    if (this._error || !this._items.some((i) => tagValue(i, DAYS_TAG)) || this._notReady().length) return false;
    return (await this._sync(true)) > 0;
  }

  /* Bring Scheduler in line with this._items (their order, days, names and blocks).
     Only what differs is changed. An item without _entity is added. */
  async _sync(dry) {
    let n0 = 0;
    const above = [], add = [];
    for (const [n, i] of this._items.entries()) {
      const days = i._days || daysOf(i), name = i._name !== undefined ? i._name : customName(i);
      const plan = this._plan(days, above);
      if (i._enabled) above.push(days);
      const other = (i.tags || []).filter((t) => t !== this._config.tag && !OWN_TAGS.some((o) => t.startsWith(o)) && !t.startsWith('paused:'));
      const data = {
        weekdays: plan.weekdays,
        timeslots: this._timeslots(i._blocks || this._blocksOf(i), plan.conditions),
        tags: [this._config.tag, DAYS_TAG + days.join(','), ORDER_TAG + n].concat(name ? [NAME_TAG + name] : [], other),
      };
      if (!i._entity) add.push([i, Object.assign({ repeat_type: 'repeat', name: this._newName(name || this._describe(days)) }, data)]);
      else if (!this._same(i, data)) { n0 += 1; if (!dry) await this._call('edit', Object.assign({ entity_id: i._entity }, data)); }
    }
    if (dry) return n0 + (await this._syncDefault(above, true));
    for (const [i, data] of add) {
      if (i._enabled) await this._call('add', data); else await this._addOff(data);
      await this._wait(150);
    }
    await this._syncDefault(above);
  }

  /* The fallback: runs the default state on every day that no schedule covers. */
  async _syncDefault(above, dry) {
    const plan = this._plan(['daily'], above), none = plan.never || this._noneMode, d = this._default;
    const spare = (this._extraDefaults || []).concat(none ? [d] : []).filter(Boolean);
    const data = none ? null : {
      weekdays: plan.weekdays,
      timeslots: this._timeslots([{ from: 0, to: 1440, state: this._defaultState }], plan.conditions),
      tags: [this._config.tag + '-default'],
    };
    if (dry) return spare.length + (none || (d && d._enabled && this._same(d, data)) ? 0 : 1);
    for (const x of spare) await this._call('remove', { entity_id: x._entity });
    if (none) return 0;
    if (!d) await this._call('add', Object.assign({ repeat_type: 'repeat', name: (this._config.title || this._friendly()) + ' – default (' + this._states[this._defaultState].label + ')' }, data));
    else {
      if (!this._same(d, data)) await this._call('edit', Object.assign({ entity_id: d._entity }, data));
      if (!d._enabled) await this._switch(d, true);
    }
    return 0;
  }

  /* Add a schedule switched off, without it running first: a start date a month ahead
     keeps it asleep until it is off. The edit clears that date. */
  async _addOff(data) {
    const before = new Set(Object.keys(this._hass.states).filter((e) => e.startsWith('switch.schedule_')));
    const d = new Date(); d.setDate(d.getDate() + 30);
    const start = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    await this._call('add', Object.assign({}, data, { start_date: start }));
    for (let n = 0; n < 30; n++) {
      await this._wait(200);
      const e = Object.keys(this._hass.states).find((x) => x.startsWith('switch.schedule_') && !before.has(x)
        && (this._hass.states[x].attributes.tags || []).includes(this._config.tag));
      if (e) {
        await this._switch({ _entity: e }, false);
        await this._wait(300);
        await this._call('edit', { entity_id: e, weekdays: data.weekdays });
        return;
      }
    }
    throw new Error('Scheduler did not add the schedule');
  }

  /* Scheduler makes the entity_id from the name, so keep it unique. */
  _newName(what) {
    const base = (this._config.title || this._friendly()) + ' – ' + what;
    this._used = this._used || new Set();
    const used = new Set([...this._used].concat(Object.values(this._hass.states).filter((x) => x.entity_id && x.entity_id.startsWith('switch.schedule_')).map((x) => String(x.attributes.friendly_name || '').replace(/^Scheduler /, ''))));
    let n = 1, name = base;
    while (used.has(name)) { n += 1; name = base + ' ' + n; }
    this._used.add(name);
    return name;
  }

  /* Do one change at a time, then read everything back. */
  async _work(fn, failed) {
    if (this._busy) return;
    this._dialog = null;
    const bad = this._notReady();   // stop before anything is changed
    if (bad.length) {
      this._toast(bad[0] + ' is not available. Try again in a minute. If it was removed for good, delete that entity first.');
      await this._load();
      this._render();
      return;
    }
    this._busy = true;
    this._render();
    try { await fn(); } catch (err) { this._toast(failed + ': ' + (err && err.message ? err.message : err)); }
    await this._wait(700);
    this._busy = false;
    await this._load();
    this._render();
  }

  async _idle() { while (this._busy) await this._wait(100); if (this._moveTimer) await this._flushMove(); }

  async _save() {
    const ed = this._edit;
    await this._idle();
    if (this._edit !== ed) return;
    const bad = this._notReady();
    if (bad.length) { this._toast(bad[0] + ' is not available. Try again in a minute.'); return; }
    if (!ed.weekdays.length) { this._toast('Pick at least one day'); return; }
    if (!ed.blocks.some((b) => b.state !== 'none')) { this._toast('Add at least one On or Off block'); return; }
    const change = { _days: ed.weekdays.slice(), _name: ed.name, _blocks: ed.blocks };
    const item = this._items.find((i) => i._entity === ed.entity);
    if (ed.entity && item) Object.assign(item, change);
    else this._items.unshift(Object.assign({ _enabled: true, tags: [] }, change));   // a new one goes to the top
    this._screen = 'list';
    this._edit = null;
    await this._work(() => this._sync(), 'Save failed');
  }

  async _delete() {
    const ed = this._edit;
    if (ed.entity && !ed.confirmDelete) { ed.confirmDelete = true; this._render(); return; }
    this._screen = 'list';
    this._edit = null;
    if (!ed.entity) { this._render(); return; }
    await this._idle();
    await this._work(async () => {
      await this._call('remove', { entity_id: ed.entity });
      this._items = this._items.filter((i) => i._entity !== ed.entity);
      await this._sync();
    }, 'Delete failed');
  }

  async _toggle(item) {
    if (this._busy) return;
    await this._flushMove();
    const it = this._items.find((i) => i._entity === item._entity);
    if (!it) return;
    it._enabled = !it._enabled;
    await this._work(async () => {
      // Off: stop it first, then the others take its days. On: the others give way first.
      if (!it._enabled) await this._switch(it, false);
      await this._sync();
      if (it._enabled) await this._switch(it, true);
    }, 'Could not switch the schedule');
  }

  /* Move up or down. Saved a moment after the last tap. */
  _move(n, by) {
    const to = n + by;
    if (this._busy || to < 0 || to >= this._items.length) return;
    const [i] = this._items.splice(n, 1);
    this._items.splice(to, 0, i);
    clearTimeout(this._moveTimer);
    this._moveTimer = setTimeout(() => this._flushMove(), 1200);
    this._render();
  }

  async _flushMove() {
    if (!this._moveTimer) return;
    clearTimeout(this._moveTimer);
    this._moveTimer = null;
    await this._work(() => this._sync(), 'Could not save the order');
  }

  /* ----- dialogs ----- */
  _ask(title, html, buttons, input) {
    this._dialog = { title, html, buttons: buttons.concat([{ label: 'Cancel', run: () => { this._dialog = null; this._render(); } }]), input };
    this._render();
    const box = this.shadowRoot.querySelector('.dbox');
    if (box && box.scrollIntoView) box.scrollIntoView({ block: 'center' });
    const inp = this.shadowRoot.querySelector('.dbox input');
    if (inp) { inp.focus(); inp.select(); }
  }

  _rename() {
    const ed = this._edit;
    const set = async (name) => {
      ed.name = name;
      this._dialog = null;
      this._render();
      const item = this._items.find((i) => i._entity === ed.entity);
      if (!item || !ed.entity) return;   // a new schedule: saved with it
      item._name = name;
      await this._work(() => this._sync(), 'Rename failed');
    };
    this._ask('Rename schedule', 'Leave it blank to use the days: ' + esc(this._describe(ed.weekdays)) + '.', [
      { label: 'Save name', main: true, run: () => set(this.shadowRoot.querySelector('.dbox input').value.trim().slice(0, 40)) },
    ], { value: ed.name || '', placeholder: this._describe(ed.weekdays) });
  }

  /* ----- copy from ----- */
  async _openCopy() {
    this._sources = null;
    this._screen = 'copy';
    this._render();
    const S = this._hass.states;
    const ents = Object.keys(S).filter((e) => e.startsWith('switch.schedule_') && !(S[e].attributes.tags || []).some((t) => t.endsWith('-default')));
    const domain = (e) => String(e || '').split('.')[0];
    const items = (await this._read(ents)).filter((i) => {
      const a = (((i.timeslots || [])[0] || {}).actions || [])[0] || {};
      const svc = a.service || a.action || '';
      if (this._config.kind === 'switch') return /\.turn_(on|off)$/.test(svc);
      return svc === (this._config.kind === 'select_preset' ? 'input_select.select_option' : 'climate.set_preset_mode') && domain(a.entity_id) === domain(this._config.entity);
    });
    const groups = {};
    for (const i of items) {
      const tag = (i.tags || []).find((t) => !OWN_TAGS.some((o) => t.startsWith(o)) && !t.startsWith('paused:')) || '';
      (groups[tag] = groups[tag] || { tag, title: String(i.name || tag).split(' – ')[0], items: [] }).items.push(i);
    }
    for (const g of Object.values(groups)) g.items.sort((a, b) => rank(a) - rank(b));
    this._sources = Object.values(groups).sort((a, b) => (a.tag === this._config.tag) - (b.tag === this._config.tag) || a.title.localeCompare(b.title));
    if (this._screen === 'copy') this._render();
  }

  _copyOne(item) {
    this._openEdit(null);
    Object.assign(this._edit, { weekdays: daysOf(item), blocks: this._blocksOf(item), name: customName(item) });
    const first = this._edit.blocks.findIndex((b) => b.state !== this._defaultState);
    this._edit.sel = first >= 0 ? first : 0;
    this._render();
  }

  _copyAll(group) {
    const n = (k) => k + ' schedule' + (k === 1 ? '' : 's');
    const mine = this._items.slice();
    const go = (replace) => {
      const copies = group.items.map((i) => ({ _enabled: replace && i._enabled, tags: [], _days: daysOf(i), _name: customName(i), _blocks: this._blocksOf(i) }));
      this._items = replace ? copies : mine.concat(copies);
      this._screen = 'list';
      return this._work(async () => {
        await this._sync();   // the copies exist before anything is removed
        if (replace) for (const m of mine) await this._call('remove', { entity_id: m._entity });
      }, 'Copy failed');
    };
    const buttons = mine.length
      ? [{ label: 'Replace', main: true, run: () => go(true) }, { label: 'Add, switched off', run: () => go(false) }]
      : [{ label: 'Copy', main: true, run: () => go(true) }];
    this._ask('Copy all from ' + group.title + '?', mine.length
      ? '<b>Replace</b> removes the ' + n(mine.length) + ' here and copies ' + n(group.items.length) + '. <b>Add</b> keeps yours and puts the copies below them, switched off.'
      : 'Copies ' + n(group.items.length) + ', on or off as they are there.', buttons);
  }

  _renderCopy() {
    const body = this._sources === null ? '<div class="empty">Loading…</div>'
      : (this._sources.map((g, gi) => '<div class="panel list"><div class="lhead"><span class="gname">' + esc(g.title) + (g.tag === this._config.tag ? ' (this one)' : '') + '</span>'
        + (g.tag === this._config.tag ? '' : '<button class="add" data-copyall="' + gi + '">Copy all</button>') + '</div>'
        + g.items.map((i, n) => '<div class="srow crow"><span class="sopen"><span class="sdays">' + esc(this._label(i)) + (i._enabled ? '' : ' <i class="off">off</i>') + '</span>'
          + '<span class="stimes">' + (customName(i) ? esc(this._describe(daysOf(i))) + ' · ' : '') + esc(this._summary(this._blocksOf(i))) + '</span>' + this._bar(this._blocksOf(i), { cls: 'thin' }) + '</span>'
          + '<button class="add" data-copy="' + gi + ':' + n + '" aria-label="Copy ' + esc(this._label(i)) + '">Copy</button></div>').join('')
        + '</div>').join('') || '<div class="empty">No other schedules to copy.</div>');
    return '<ha-card><div class="wrap"><div class="head row">' + BACK
      + '<div style="flex:1;min-width:0"><div class="h1">Copy from…</div><div class="sub">To ' + esc(this._config.title || this._friendly()) + '</div></div></div>'
      + body + '<span class="foot">Copy opens it for you to check before saving. Temperatures aren\'t copied: Comfort, Eco and Frost keep this device\'s own values.</span></div>' + this._renderDialog() + '</ha-card>';
  }

  _renderDialog() {
    const d = this._dialog;
    if (!d) return '';
    return '<div class="dim"><div class="dbox" role="dialog" aria-label="' + esc(d.title) + '"><div class="h1">' + esc(d.title) + '</div><div class="dtext">' + d.html + '</div>'
      + (d.input ? '<input type="text" maxlength="40" value="' + esc(d.input.value) + '" placeholder="' + esc(d.input.placeholder) + '" aria-label="Name">' : '')
      + d.buttons.map((b, i) => '<button class="' + (b.main ? 'save' : 'ghost') + '" data-dlg="' + i + '">' + esc(b.label) + '</button>').join('') + '</div></div>';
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
        weekdays: daysOf(item),
        blocks: this._blocksOf(item),
        sel: 0,
        name: customName(item),
      };
      const firstNonDefault = this._edit.blocks.findIndex((b) => b.state !== this._defaultState);
      this._edit.sel = firstNonDefault >= 0 ? firstNonDefault : 0;
    } else {
      const has = (d) => this._items.some((i) => daysOf(i)[0] === d);
      this._edit = {
        entity: null,
        weekdays: has('daily') ? [] : !has('workday') ? ['workday'] : !has('weekend') ? ['weekend'] : [],
        blocks: [{ from: 0, to: 1440, state: this._defaultState }],
        sel: 0,
        name: '',
      };
    }
    this._screen = 'edit';
    this._render();
  }

  /* ----- days off ----- */
  _daysOff() {
    const S = (this._hass && this._hass.states) || {};
    return tidyDaysOff(parseDaysOff(this._offEntities.map((e) => (S[e] ? S[e].state : '')).join(' ')), isoOf(new Date()));
  }

  async _saveDaysOff(list) {
    const S = this._hass.states, missing = this._offEntities.find((e) => !S[e]);
    if (missing) { this._toast(missing + ' not found'); return false; }
    // Fill the helpers in date order.
    const text = this._offEntities.map(() => '');
    let n = 0;
    for (const t of formatDaysOff(tidyDaysOff(list, isoOf(new Date()))).split(' ').filter(Boolean)) {
      while (n < text.length && (text[n] ? text[n] + ' ' : '').length + t.length > (S[this._offEntities[n]].attributes.max || 100)) n += 1;
      if (n >= text.length) { this._toast('The list is full. Delete some dates first.'); return false; }
      text[n] += (text[n] ? ' ' : '') + t;
    }
    try {
      for (const [k, e] of this._offEntities.entries()) {
        if (S[e].state !== text[k]) await this._hass.callService('input_text', 'set_value', { value: text[k] }, { entity_id: e });
      }
      return true;
    } catch (err) { this._toast('Could not save: ' + (err && err.message ? err.message : err)); return false; }
  }

  _dateText(iso) {
    const today = isoOf(new Date());
    if (iso === today) return 'Today';
    const d = dateOf(iso);
    return DAY_ABBR[(d.getDay() + 6) % 7] + ' ' + d.getDate() + ' ' + MONTHS[d.getMonth()] + (iso.slice(0, 4) !== today.slice(0, 4) ? ' ' + d.getFullYear() : '');
  }

  _dayName(iso) { const d = dateOf(iso); return DAY_ABBR[(d.getDay() + 6) % 7] + ' ' + d.getDate() + ' ' + MONTHS[d.getMonth()]; }

  _rangeText(f, u) {
    const today = isoOf(new Date());
    if (f < today) return u === today ? 'Today (last day)' : 'Now until ' + this._dateText(u);
    if (f === u) return this._dateText(f);
    const from = this._dateText(f);
    return (f.slice(0, 4) === u.slice(0, 4) ? from.replace(/ \d{4}$/, '') : from) + ' – ' + this._dateText(u);
  }

  _whoText(not) {
    const people = this._config.people || [], off = people.filter((x) => !not.includes(x.id)).map((x) => x.name);
    return !people.length ? '' : off.length === people.length ? 'Everyone off' : off.length ? off.join(' and ') + ' off' : '';
  }

  /* Save a booking. If it shares dates with others for different people, ask first. */
  async _bookDaysOff(f, u, others, close) {
    const r = [f, u, this._range.not], people = this._config.people || [];
    if (people.length && people.every((x) => r[2].includes(x.id))) { this._toast('Choose at least one person who is off'); return; }
    const save = async (combine) => { this._dialog = null; if (await this._saveDaysOff(addDayOff(others, r, combine))) close(); else this._render(); };
    const clash = others.filter((o) => o[0] <= u && f <= o[1] && o[2] !== r[2]);
    if (!clash.length) { await save(false); return; }
    this._ask('Some dates are already booked', clash.map((o) => '<b>' + esc(this._rangeText(o[0], o[1])) + '</b>: ' + esc(this._whoText(o[2]).toLowerCase().startsWith('everyone') ? 'everyone off' : this._whoText(o[2]))).join('<br>')
      + '<br><br><b>Combine</b> adds ' + esc(this._whoText(r[2]).replace(/ off$/, '')) + ' to whoever is already off. <b>Replace</b> uses only the new choice on the shared dates.', [
      { label: 'Combine', main: true, run: () => save(true) }, { label: 'Replace', run: () => save(false) }]);
  }

  _renderDaysOff() {
    const today = isoOf(new Date()), list = this._daysOff();
    const has = (iso) => list.some((r) => r[0] <= iso && iso <= r[1] && !r[2]);
    const quick = [[today, 'Today'], [addDays(today, 1), 'Tomorrow']].map(([iso, name]) => '<button class="big" data-one="' + iso + '"' + (has(iso) ? ' disabled' : '') + '><b>' + name + '</b><span>' + (has(iso) ? 'Already off' : esc(this._dayName(iso))) + '</span></button>').join('');
    const r = this._range;
    const people = this._config.people || [];
    const switches = !r || !people.length ? '' : '<span class="caps or">Who\'s off?</span>' + people.map((o) => {
      const off = !r.not.includes(o.id);
      return '<button class="drow who" data-who="' + esc(o.id) + '" role="switch" aria-checked="' + off + '"><span>' + esc(o.name) + '</span><span class="tog' + (off ? ' on' : '') + '"><span></span></span></button>';
    }).join('');
    const form = !r ? '' : '<div class="panel"><span class="ptitle">' + (r.old ? 'Change dates' : 'Add a day off') + '</span>'
      + switches
      + (r.old ? '' : quick + '<span class="caps or">Or choose dates</span>')
      + '<label class="drow">First day off<input type="date" data-rf value="' + r.from + '"' + (r.from >= today ? ' min="' + today + '"' : '') + '></label>'
      + '<label class="drow">Last day off<input type="date" data-ru value="' + r.until + '" min="' + (r.from > today ? r.from : today) + '"></label>'
      + '<button class="save" data-rsave="1">Save</button>'
      + (r.old ? '<button class="del" data-rdel="1">Delete</button>' : '') + '<button class="ghost" data-rcancel="1">Cancel</button></div>';
    const rows = list.map(([f, u, o], n) => {
      const days = Math.round((dateOf(u) - dateOf(f)) / 864e5) + 1;
      const notes = [f < today && u !== f ? 'Started ' + this._dateText(f) : '', f !== u ? days + ' days' : ''].concat(this._whoText(o)).filter(Boolean);
      return '<div class="srow"><span class="sopen"><span class="sdays">' + esc(this._rangeText(f, u)) + '</span>'
        + (notes.length ? '<span class="stimes">' + esc(notes.join(' · ')) + '</span>' : '') + '</span>'
        + '<button class="add" data-redit="' + n + '">Edit</button></div>';
    }).join('') || '<div class="empty">No days off planned.</div>';
    return '<ha-card><div class="wrap">' + form
      + (r ? '' : '<div class="panel list"><div class="lhead"><span class="caps">Planned days off</span><button class="add" data-radd="1">+ Add dates</button></div>' + rows + '</div>') + '</div>' + this._renderDialog() + '</ha-card>';
  }

  _bindDaysOff() {
    const on = (sel, ev, fn) => this.shadowRoot.querySelectorAll(sel).forEach((el) => el.addEventListener(ev, fn));
    const close = () => { this._range = null; this._render(); };
    on('[data-dlg]', 'click', (e) => { const b = this._dialog && this._dialog.buttons[+e.currentTarget.dataset.dlg]; if (b) b.run(); });
    on('[data-one]', 'click', (e) => { const d = e.currentTarget.dataset.one; this._bookDaysOff(d, d, this._daysOff(), close); });
    on('[data-radd]', 'click', () => { const d = addDays(isoOf(new Date()), 1); this._range = { from: d, until: d, not: '', old: null }; this._render(); });
    on('[data-redit]', 'click', (e) => { const r = this._daysOff()[+e.currentTarget.dataset.redit]; if (r) { this._range = { from: r[0], until: r[1], not: r[2], old: r }; this._render(); } });
    on('[data-who]', 'click', (e) => { const o = e.currentTarget.dataset.who, r = this._range; r.not = r.not.includes(o) ? r.not.replace(o, '') : [...r.not, o].sort().join(''); this._render(); });
    on('[data-rf]', 'change', (e) => { if (!e.target.value) return; this._range.from = e.target.value; if (this._range.until < this._range.from) this._range.until = this._range.from; this._render(); });
    on('[data-ru]', 'change', (e) => { if (e.target.value) this._range.until = e.target.value; });
    on('[data-rcancel]', 'click', close);
    const others = () => { const o = this._range.old; return this._daysOff().filter((r) => !o || r[0] !== o[0] || r[1] !== o[1]); };
    const changed = () => {
      const o = this._range.old;
      if (!o || this._daysOff().some((r) => r[0] === o[0] && r[1] === o[1] && r[2] === o[2])) return false;
      this._toast('This booking was changed somewhere else. Check the list and try again.');
      close();
      return true;
    };
    on('[data-rdel]', 'click', async () => { if (changed()) return; if (await this._saveDaysOff(others())) close(); });
    on('[data-rsave]', 'click', async () => {
      if (changed()) return;
      const r = this._range;
      if (r.until < r.from) { this._toast('The last day is before the first day'); return; }
      if (r.until < isoOf(new Date())) { this._toast('Those dates have passed'); return; }
      await this._bookDaysOff(r.from, r.until, others(), close);
    });
  }

  /* ----- rendering ----- */
  _render() {
    if (!this._config) return;
    const v = this._config.view;
    if (v === 'spacer') {
      this.shadowRoot.innerHTML = '<div style="height:' + (+this._config.bottom_space || 90) + 'px"></div>';
      return;
    }
    if (v === 'days_off') {
      this.shadowRoot.innerHTML = '<style>' + STYLES + '</style>' + this._renderDaysOff();
      this._bindDaysOff();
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
    else if (this._screen === 'copy') body = this._renderCopy();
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
    const it = this._itemFor(t);
    const blocks = it ? this._blocksOf(it) : [{ from: 0, to: 1440, state: this._defaultState }];
    const segs = blocks.map((b) => {
      const st = this._states[b.state];
      const len = b.to - b.from;
      return '<div style="flex:' + len + ';background:' + st.bg + '" title="' + st.label + ' ' + fmt(b.from) + '–' + fmt(b.to) + '"></div>';
    }).join('');
    const now = this._nowMin();
    return '<ha-card><div class="wrap"><div class="panel">'
      + '<div class="selrow"><b>Today · ' + DAY_FULL[t.idx] + '</b><span class="sub">' + esc(it ? this._label(it) + ' schedule' : 'No schedule · ' + this._states[this._defaultState].label) + '</span></div>'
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
      const it = this._itemFor(d);
      const blocks = it ? this._blocksOf(it) : [{ from: 0, to: 1440, state: this._defaultState }];
      return '<div class="wrow"><span class="wday' + (d.today ? ' tday' : '') + '">' + DAY_ABBR[d.idx] + ' <small>' + d.date + '</small>' + (d.idx < 5 && this._isHoliday(d) ? '*' : '') + '</span>'
        + this._bar(blocks, { cls: d.today ? 'tbar' : '' }) + '</div>';
    }).join('');
    const hol = days.some((d) => d.idx < 5 && this._isHoliday(d)) ? '<span class="foot">* bank holiday or day off: uses the weekend plan</span>' : '';
    const UP = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M6 15l6-6 6 6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    const many = this._items.length > 1, above = [];
    const rows = this._items.map((i, n) => {
      const days = i._days || daysOf(i), blocks = i._blocks || this._blocksOf(i);
      const name = i._name !== undefined ? i._name : customName(i), label = name || this._describe(days);
      const g = isGroup(days) ? days[0] : '', gone = g && !this._hass.states[g];
      const never = this._plan(days, above).never || above.some((a) => isGroup(a) && ((this._group(a[0]) || {}).members || []).includes(g));
      const warn = !i._enabled ? '' : gone ? 'Not used: these days no longer exist' : never ? 'Not used: the ones above cover its days'
        : g && above.some((a) => a[0] === 'workday') ? 'Only used on days off. Move it above Workdays to use it every week.' : '';
      if (i._enabled) above.push(days);
      return '<div class="srow">'
        + (many ? '<span class="moves"><button class="mv" data-up="' + n + '" aria-label="Move ' + esc(label) + ' up"' + (n === 0 || this._busy ? ' disabled' : '') + '>' + UP + '</button>'
          + '<button class="mv dn" data-down="' + n + '" aria-label="Move ' + esc(label) + ' down"' + (n === this._items.length - 1 || this._busy ? ' disabled' : '') + '>' + UP + '</button></span>' : '')
        + '<button class="sopen" data-open="' + n + '"' + (this._busy ? ' disabled' : '') + '><span class="sdays">' + esc(label) + '</span><span class="stimes">' + (name ? esc(this._describe(days)) + ' · ' : '') + esc(this._summary(blocks)) + '</span>'
        + (warn ? '<span class="stimes warn">' + warn + '</span>' : '') + '</button>'
        + '<button class="tog' + (i._enabled ? ' on' : '') + '" data-tog="' + n + '" role="switch" aria-checked="' + (i._enabled ? 'true' : 'false') + '" aria-label="' + esc(label) + ' schedule"' + (this._busy ? ' disabled' : '') + '><span></span></button>'
        + '</div>';
    }).join('') || '<div class="empty">No schedules yet. Tap + Add.</div>';
    return '<ha-card><div class="wrap">'
      + (this._config.title ? '<div class="head"><div class="h1">' + esc(this._config.title) + '</div><div class="sub">' + esc(this._headerText()) + '</div></div>' : '<div class="sub">' + esc(this._headerText()) + '</div>')
      + (this._error ? '<div class="err">' + esc(this._error) + '</div>' : '')
      + (this._stale && !this._busy ? '<div class="panel stale"><b>These schedules need an update</b><span>What is saved doesn\'t match this list, so a day could be missed.</span><button class="save" data-fix="1">Update</button></div>' : '')
      + '<div class="panel"><span class="ptitle">Next 7 days</span>' + week
      + '<div class="scale"><span>00</span><span>06</span><span>12</span><span>18</span><span>24</span></div>'
      + '<div class="keys">' + keyLabels + '</div>' + hol + '</div>'
      + '<div class="panel list"><div class="lhead"><span class="caps">Schedules</span>'
      + '<span class="lbtns"><button class="add" data-copyfrom="1">Copy from…</button><button class="add" data-add="1">+ Add</button></span></div>' + rows + '</div>'
      + '<span class="foot">' + (many ? 'If two schedules share a day, the higher one is used. ' : '') + (this._noneMode ? 'Days without a schedule are left alone.' : 'A day with no schedule stays ' + (this._config.kind !== 'switch' ? 'on ' + esc(this._states[this._defaultState].label) : esc(this._states[this._defaultState].label.toLowerCase())) + ' all day.') + ' Tap a schedule to change its days or times.</span>'
      + '</div>' + this._renderDialog() + '</ha-card>';
  }

  _renderEdit() {
    const ed = this._edit;
    // Preset days in a list; picking single days below makes it "Chosen days".
    const presets = [['workday', 'Workdays'], ['weekend', 'Weekends + bank holidays'], ['daily', 'Every day']].concat(this._groups().map((g) => [g.id, g.name]));
    const preset = ed.weekdays.length === 1 && !DAYS.includes(ed.weekdays[0]) ? ed.weekdays[0] : '';
    if (preset && !presets.some((x) => x[0] === preset)) presets.push([preset, 'Unknown days']);
    const quick = '<select class="pick" data-preset aria-label="Days">' + [['', 'Chosen days']].concat(presets)
      .map((x) => '<option value="' + esc(x[0]) + '"' + (x[0] === preset ? ' selected' : '') + '>' + esc(x[1]) + '</option>').join('') + '</select>';
    const mine = this._dayIdx(ed.weekdays);
    const dayBtns = DAYS.map((d, i) => {
      const on = mine.includes(i);
      return '<button class="day' + (on ? ' sel' : '') + '" data-day="' + i + '" aria-pressed="' + on + '" aria-label="' + DAY_FULL[i] + '">' + DAY_SHORT[i] + '</button>';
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
      + '<div class="head row">' + BACK
      + '<div style="flex:1;min-width:0"><div class="h1">' + esc(this._config.title || this._friendly()) + '</div><div class="sub">' + esc(ed.name || this._describe(ed.weekdays)) + ' <button class="link" data-rename="1">(rename)</button></div></div>'
      + '<button class="save small" data-save="1">Save</button></div>'
      + '<div class="panel"><span class="ptitle">Days</span>' + quick + '<div class="days">' + dayBtns + '</div>'
      + '<span class="foot">' + (isGroup(ed.weekdays) ? 'Follows the days set for ' + esc(this._describe(ed.weekdays)) + (((g) => g && (g.person || g.members.length))(this._group(ed.weekdays[0])) ? '. Bank holidays are left out, and so are days they have off. Keep it above Workdays and Weekends.' : '. Bank holidays and days off are left out.') : 'If another schedule has the same day, the one higher in the list is used.') + '</span></div>'
      + '<div class="panel"><span class="ptitle">Day plan · tap a block, drag the edges</span>'
      + '<div class="plan"><div class="segs">' + segs + '</div>' + handles + '</div>'
      + '<div class="scale abs"><span style="left:0">00</span><span style="left:25%">06</span><span style="left:50%">12</span><span style="left:75%">18</span><span style="right:0">24</span></div>'
      + '<div class="selbox"><div class="selrow"><b>Selected block</b><span class="seltime"><input type="time" step="900" data-from value="' + fmt(cur.from) + '"' + (ed.sel === 0 ? ' disabled' : '') + '>–<input type="time" step="900" data-to value="' + (cur.to >= 1440 ? '23:59' : fmt(cur.to)) + '"' + (ed.sel === blocks.length - 1 ? ' disabled' : '') + '></span></div>'
      + '<div class="acts" style="grid-template-columns:repeat(' + nActs + ',minmax(0,1fr))">' + acts + '</div>'
      + '<div class="pair"><button class="ghost" data-split="1">Split block</button><button class="ghost" data-merge="1">Merge with next</button></div></div></div>'
      + '<div class="pair bottom"><button class="del" data-del="1">' + (ed.entity ? (ed.confirmDelete ? 'Tap again to delete' : 'Delete') : 'Cancel') + '</button><button class="save" data-save="1">Save</button></div>'
      + '</div>' + this._renderDialog() + '</ha-card>';
  }

  _bind() {
    const r = this.shadowRoot;
    const on = (sel, ev, fn) => r.querySelectorAll(sel).forEach((el) => el.addEventListener(ev, fn));
    on('[data-open]', 'click', (e) => this._openEdit(this._items[+e.currentTarget.dataset.open]));
    on('[data-tog]', 'click', (e) => this._toggle(this._items[+e.currentTarget.dataset.tog]));
    on('[data-up]', 'click', (e) => this._move(+e.currentTarget.dataset.up, -1));
    on('[data-down]', 'click', (e) => this._move(+e.currentTarget.dataset.down, 1));
    on('[data-fix]', 'click', () => this._work(() => this._sync(), 'Update failed'));
    on('[data-add]', 'click', () => this._openEdit(null));
    on('[data-copyfrom]', 'click', () => this._openCopy());
    on('[data-dlg]', 'click', (e) => { const b = this._dialog && this._dialog.buttons[+e.currentTarget.dataset.dlg]; if (b) b.run(); });
    on('.dbox input', 'keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') this._dialog.buttons[0].run(); });
    if (this._screen === 'copy') {
      on('[data-back]', 'click', () => { this._screen = 'list'; this._dialog = null; this._render(); });
      on('[data-copy]', 'click', (e) => { const [g, n] = e.currentTarget.dataset.copy.split(':'); this._copyOne(this._sources[+g].items[+n]); });
      on('[data-copyall]', 'click', (e) => this._copyAll(this._sources[+e.currentTarget.dataset.copyall]));
    }
    if (this._screen !== 'edit' || !this._edit) return;
    const ed = this._edit;
    on('[data-back]', 'click', () => { this._screen = 'list'; this._edit = null; this._dialog = null; this._render(); });
    on('[data-rename]', 'click', () => this._rename());
    on('[data-save]', 'click', () => this._save());
    on('[data-del]', 'click', () => this._delete());
    on('[data-preset]', 'change', (e) => { const v = e.currentTarget.value; ed.weekdays = v ? [v] : this._dayIdx(ed.weekdays).map((i) => DAYS[i]); this._render(); });
    on('[data-day]', 'click', (e) => {
      const i = +e.currentTarget.dataset.day;
      // Switching to single days: expand workday/weekend/daily into plain days first.
      const days = new Set(this._dayIdx(ed.weekdays));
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

const BACK = '<button class="back" data-back="1" aria-label="Back"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 6-6 6 6 6"></path></svg></button>';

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
.wday small{font-size:8px}
.wday{width:42px;flex:none;white-space:nowrap;font-size:12px;font-weight:500;color:var(--secondary-text-color,#5B6270)}
.wday.tday{font-weight:700;color:var(--primary-text-color,#1F2328)}
.bar{position:relative;flex:1;display:flex;height:18px;border-radius:5px;overflow:hidden}
.bar.tbar{outline:2px solid var(--primary-text-color,#1F2328);outline-offset:1px;overflow:visible}
.bar.tbar>div:first-child{border-radius:5px 0 0 5px}.bar.tbar>div:last-child{border-radius:0 5px 5px 0}
.bar.thin{flex:none;height:8px;border-radius:4px;overflow:visible}
.now{position:absolute;top:-3px;bottom:-3px;width:2px;margin-left:-1px;background:var(--primary-text-color,#1F2328);border-radius:1px}
.scale{display:flex;justify-content:space-between;font-size:11px;padding-left:52px;margin-top:2px}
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
.days{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:6px;margin-top:4px}
.chip,.day{min-height:40px;border:1px solid var(--divider-color,#D5D9DE);border-radius:22px;background:var(--card-background-color,#fff);color:var(--primary-text-color,#1F2328);font-size:13px;font-weight:600;padding:0 6px}
.day{height:44px;padding:0}
.stale{border:1px solid var(--warning-color,#E0A030)}
.stale span{font-size:13px;line-height:1.4}
.big{display:flex;align-items:center;justify-content:space-between;width:100%;min-height:54px;padding:0 20px;border:0;border-radius:27px;font:inherit;font-size:15px;background:var(--card-background-color,#fff);color:var(--primary-text-color,#1F2328)}
.big span{font-size:13px;opacity:.75}
.panel>.big{border:1px solid var(--divider-color,#D5D9DE);margin-top:8px}
.big:disabled{opacity:.45}
.or{margin-top:14px}
.drow{display:flex;align-items:center;justify-content:space-between;gap:12px;font-size:14px;min-height:48px}
.who{width:100%;background:none;border:0;padding:0;font:inherit;font-size:15px;color:inherit;text-align:left}
.who .tog{pointer-events:none}
.drow input{font:inherit;font-size:16px;padding:9px 12px;border:1px solid var(--divider-color,#D5D9DE);border-radius:14px;background:transparent;color:inherit;color-scheme:light dark}
.panel>.save,.panel>.del,.panel>.ghost{width:100%;min-height:46px;flex:none;margin-top:6px}
.moves{display:flex;flex-direction:column;margin:4px 6px 4px -8px;flex:none}
.mv{width:40px;height:32px;display:flex;align-items:center;justify-content:center;background:none;border:0;padding:0;color:var(--primary-text-color,#1F2328)}
.mv.dn svg{transform:rotate(180deg)}
.mv:disabled{opacity:.2}
.warn{color:var(--warning-color,#E0A030)}
.pick{appearance:none;-webkit-appearance:none;width:100%;min-height:48px;padding:0 44px 0 18px;border:1px solid var(--divider-color,#D5D9DE);border-radius:24px;font:inherit;font-size:15px;font-weight:600;color:var(--primary-text-color,#1F2328);background:var(--card-background-color,#fff) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M6 9l6 6 6-6' fill='none' stroke='%238a919b' stroke-width='2.4' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E") no-repeat right 14px center/22px}
.pick option{background:var(--card-background-color,#fff);color:var(--primary-text-color,#1F2328)}
.lbtns{display:flex;gap:6px}
.gname{font-size:15px;font-weight:700}
.link{background:none;border:0;padding:6px 4px;margin:-6px 0;color:var(--primary-color,#1C5FA8);font-size:13px;text-decoration:underline}
.crow{gap:12px}
.crow .add{flex:none}
.crow .bar.thin{margin-top:6px;overflow:hidden}
.off{font-style:normal;font-size:11px;font-weight:600;color:var(--secondary-text-color,#5B6270);border:1px solid var(--divider-color,#D5D9DE);border-radius:8px;padding:1px 6px;margin-left:4px}
ha-card{position:relative}
.dim{position:absolute;inset:0;background:rgba(0,0,0,.55);display:flex;align-items:flex-start;justify-content:center;padding:40px 12px;z-index:5;border-radius:18px}
.dbox{position:sticky;top:40px;width:100%;max-width:400px;box-sizing:border-box;background:var(--card-background-color,#fff);color:var(--primary-text-color,#1F2328);border-radius:22px;padding:18px;display:flex;flex-direction:column;gap:10px;box-shadow:0 8px 30px rgba(0,0,0,.4)}
.dbox .save,.dbox .ghost{flex:none;min-height:46px;border-radius:23px;font-size:14px}
.dtext{font-size:14px;line-height:1.45}
.dbox input{font:inherit;font-size:16px;padding:12px 14px;border:1px solid var(--divider-color,#D5D9DE);border-radius:14px;background:transparent;color:inherit;box-sizing:border-box;width:100%}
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

