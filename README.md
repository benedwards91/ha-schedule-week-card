# Schedule Week Card

A Home Assistant dashboard card that shows a device's schedules as a **week of coloured bars** and lets you **edit a day plan by dragging the edges between blocks** (15-minute steps). Built for phones.

It sits on top of the [Scheduler component](https://github.com/nielsfaber/scheduler-component): Scheduler stores and runs the schedules, this card is only the screen. If the card is removed, the schedules keep running and can still be edited in the Scheduler card.

- **On/off devices** (switches, lights): blocks are On or Off.
- **Heating** (`climate` with presets, e.g. Versatile Thermostat): blocks are Comfort, Eco or Frost; the header shows each preset's temperature where the thermostat publishes it (`comfort_temp`, `eco_temp`, `frost_temp`).
- **Names** (since 0.4.0): tap **(rename)** under the title while editing a schedule. Kept in a `name:` tag, so the schedule's entity ID never changes.
- **Copy from…** (since 0.4.0): copy one schedule, or all of them, from another device of the same kind.
- **Priority** (since 0.4.0): schedules can share days, and the one higher in the list is used. Move them with the arrows. The card gives each schedule the days and conditions left over by the ones above it, so Scheduler does the switching and the card doesn't need to be open.
- **The week view** shows today and the six days after it, in Monday to Sunday order with dates (since 0.4.2). Weekdays that have already been this week show next week's date, so its bank holidays and days off are marked too.
- **Day groups** (since 0.4.0): any binary sensor with a `schedule_days_name` attribute (its label) and a `weekdays` attribute (`['tue', 'thu']`) appears in the days list, for example work-from-home days. It should be on while today is one of its days, and off on bank holidays. With a `days_off_person` attribute (that person's letter), it also counts on days off that the person doesn't have off. `members: [entity IDs]` makes a group of other groups.
- **Days off** (`view: days_off`, since 0.4.0): a list of planned dates to add to (today, tomorrow or a range), change or delete, kept in `entities:`, one or more `input_text` helpers with `max: 255` (about 18 bookings each). Dates that have passed are dropped. `people:` (since 0.4.1), for example `[{id: a, name: Alex}, {id: s, name: Sam}]`, adds a choice of who is off; the letters of those who are not off are stored after the dates (`+s`), so no letters means everyone. A template on top of the Workday sensor can then switch those days to the weekend plan.
- **Workdays / Weekends + bank holidays** in the days list use Scheduler's `workday` / `weekend`, which follow the [Workday](https://www.home-assistant.io/integrations/workday/) integration.
- **Default for uncovered days:** the card keeps one extra Scheduler schedule (tag `<tag>-default`) that sets the default state on days no switched-on schedule covers. Switching a schedule off from the card applies the default straight away if today is affected.
- **Today strip** (`view: today`): a thin bar with a "now" marker, for under a button.
  - `show_text: false` hides the "Today · …" line (since 0.3.0).
  - `attached: true` draws only a slim bar inside the bottom edge of the card directly above it (since 0.3.0). The card above needs about 14 px of spare height at the bottom, for example with Bubble Card:

    ```yaml
    styles: |
      .bubble-button-card-container { height: 64px !important; border-radius: 26px !important; }
      .bubble-button-card { height: 50px !important; }
    ```

    Fine-tune with the CSS variables `--swc-attached-inset` (22px) and `--swc-attached-offset` (8px).
- **Leave days alone** (`default: none`, for lights you mostly control by hand): blocks can be On, Off or **No change** (hatched grey); No change sends nothing, and no default schedule is kept for days without a schedule.
- The today strip and panel stay hidden until the device has a schedule (`hide_if_empty: false` to always show them).
- `view: spacer` with `bottom_space` gives an empty block, e.g. at the end of another pop-up so a bottom tab bar doesn't cover it.
- **Today panel** (`view: today_large`): a taller labelled bar with the day name, which schedule applies and a scale, for a room pop-up.
- Follows Home Assistant light or dark mode, including the block colours.
- Designed to sit inside a pop-up: transparent background with white panels (set `--swc-sheet` to give it its own background).

## Requirements
- Scheduler component (integration) installed and set up.
- Optional: Workday integration (`binary_sensor.workday_sensor`) for bank holidays. If `binary_sensor.workday_sensor` is a template on top of the integration's renamed sensor, the card finds that sensor itself. A `days_off` attribute (`[['2026-12-24', '2027-01-02', ''], …]`, the third being the letters of those who are not off) on the template marks extra days off in the week view (since 0.4.0).

## Install
Marketplace (HACS) › ⋮ › Custom repositories › add this repository's URL as **Dashboard** › open **Schedule Week Card** › Download › reload the browser.

## Configuration
```yaml
type: custom:schedule-week-card
entity: switch.living_room_plug_xmas_tree   # the device to schedule
tag: xmas-tree                              # groups this device's schedules
title: Xmas tree schedule                   # optional
kind: switch                                # switch, climate_preset or select_preset (see below)
preset_entity: climate.vt_living_room       # select_preset only: thermostat whose preset temperatures the header shows
default: "off"                              # state on days without a schedule (heating: eco; lights left alone: none)
view: week                                  # week (default), today or today_large
workday_entity: binary_sensor.workday_calendar # optional, found by itself
bottom_space: 90                            # optional: empty space (px) under the card, e.g. above a bottom tab bar
```

## Kinds
- `switch` (default for non-climate entities): On / Off blocks, saved as `turn_on` / `turn_off`.
- `climate_preset` (default for `climate.` entities): Comfort / Eco / Frost blocks, saved as `climate.set_preset_mode`.
- `select_preset` (default for `input_select.` entities, since 0.2.0): Comfort / Eco / Frost blocks saved as `input_select.select_option` with the options `comfort`, `eco`, `frost`. For a "schedule layer" where something else decides what the thermostat finally gets.

## Notes
- Schedules saved with 0.4.0 use Scheduler conditions and `days:`/`order:` tags that older versions of the card don't understand. Before renaming `binary_sensor.workday_sensor`, note that Scheduler also renames it inside existing schedules.
- Change and switch schedules in this card rather than elsewhere: the rules of all the schedules of a device depend on each other. If they ever get out of step (a save that was cut off, a schedule switched elsewhere, a removed day group), the card shows an **Update** button.
- Exact times can be typed in the Selected block row.
- Plain web component, no outside libraries.

MIT licence.
