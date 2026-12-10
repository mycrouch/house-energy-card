# House Energy Card

A Home Assistant Lovelace card that shows your home's power as an isometric house: solar panels on the roof, the grid connection, the household load and three big loads (hot water, pool and air conditioning), with animated flow lines that follow the power in real time.

| Exporting | Importing |
| --- | --- |
| ![Exporting](images/exporting.png) | ![Importing](images/importing.png) |

## Features

- **Live flows.** Dots run along the wiring from the panels, to and from the grid, into the house, and out to the hot water tank, pool and air con. They speed up as power rises and reverse when the grid flips between importing and exporting.
- **Panel by panel.** Each roof panel brightens with its own microinverter's output. Tap a panel to open that inverter.
- **Grid status.** Shows Importing, Exporting or Balanced, colour-coded.
- **Big loads.** Optional hot water, pool and air con sensors. The tank's element glows while heating, the pool ripples while the pump runs, and the air con's wall-mounted outdoor unit spins its fan while it draws power.
- **Air con mode.** Add the climate entity and the unit's light, flow dots and label follow the mode: blue for cool, red for heat, teal for dry, grey for fan.
- **Today at a glance.** Two tiles show how much of today's energy came from solar instead of the grid, and today's solar production with the share exported. Both come from the recorder's long-term statistics, so the figures match the Energy dashboard.
- **Follows your theme.** The card background, text and tiles use your theme colours, so it sits in with the cards around it, light or dark.
- **Tap for detail.** Every value opens its entity's more-info dialog.

## House Power Graph Card

The same file also provides a companion card: one calendar day of energy in 15-minute bars. Above the line is where the energy came from (solar, then grid import). Below the line is where it went (the house, then export).

| Wide column | Narrow column |
| --- | --- |
| ![Day view](images/day-view.png) | ![Day view, narrow](images/day-view-narrow.png) |

- **Daily summary.** Imported and Produced flow into a Consumed ring, coloured by how much came from solar, with Exported and net export or import beside it.
- **Any day.** Arrows step back through previous days, and the title follows (Energy today, then Energy). Today's bars stop at the last complete quarter-hour.
- **Series toggles.** Tap Produced, Consumed or Grid to show or hide them.
- **Touch for detail.** Hover or touch a bar for that quarter-hour's figures.
- **Exact totals.** Point it at your cumulative energy sensors and the totals match the Energy dashboard. Without them it adds up the 15-minute readings.

```yaml
type: custom:house-power-graph-card
solar: sensor.envoy_current_power_production
grid: sensor.envoy_current_net_power_consumption
production_total: sensor.envoy_lifetime_energy_production
import_total: sensor.envoy_lifetime_net_energy_consumption
export_total: sensor.envoy_lifetime_net_energy_production
```

## House Solar Card

A third card in the same file draws every panel on the roof. Each panel fills with amber from the bottom in proportion to its live output against its rating, so a weak panel stands out without reading the numbers.

| Wide column | Narrow column |
| --- | --- |
| ![Solar panels](images/solar.png) | ![Solar panels, narrow](images/solar-narrow.png) |

- **Roof layout.** List the panels in roof order and set how many sit in a row. Panel labels come from each sensor's name (`Solar Panel T1` shows as `T1`).
- **Lagging panels.** Panels that have made a set percentage less energy than the median panel today get an orange outline and a note. It compares today's energy, not the live reading, so a passing cloud doesn't trip it.
- **Tap for detail.** Each panel opens its microinverter's more-info dialog.

```yaml
type: custom:house-solar-card
title: Solar panels
columns: 6            # panels per row
panel_aspect: 1.55    # panel height ÷ width; raise it to make the card taller
panel_max: 300        # W, a panel's maximum output (sets the fill scale)
low_threshold: 12     # %, flag panels this far below the median today
panels:
  - sensor.inverter_482342005862
  - sensor.inverter_482342005823
  - entity: sensor.inverter_482342005724
    name: North 3       # optional label override
```

All three cards adapt to narrow columns: on a phone the text and ring resize to stay readable.

## Installation

### HACS (custom repository)

1. HACS → three-dot menu → Custom repositories.
2. Add `https://github.com/mycrouch/house-energy-card` with type **Dashboard**.
3. Download **House Energy Card**, then hard-refresh the browser.

### Manual

Copy `house-energy-card.js` to `/config/www/`, then add `/local/house-energy-card.js` as a JavaScript module under Settings → Dashboards → Resources.

## Configuration

Add the card from the card picker ("House Energy Card"). It picks a starting set of sensors from your instance, such as an Enphase Envoy's production and net consumption sensors and any `sensor.inverter_*` panels, then everything is editable in the visual editor. YAML equivalent:

```yaml
type: custom:house-energy-card
title: Energy
solar: sensor.envoy_current_power_production
grid: sensor.envoy_current_net_power_consumption
home: sensor.envoy_current_power_consumption
hot_water: sensor.hot_water_power
pool: sensor.pool_power
aircon: sensor.air_conditioner_power
aircon_climate: climate.daikin
panels:
  - sensor.inverter_1
  - sensor.inverter_2
  # … up to 11, top row first
production_total: sensor.envoy_lifetime_energy_production
import_total: sensor.envoy_lifetime_net_energy_consumption
export_total: sensor.envoy_lifetime_net_energy_production
```

| Option | Default | Description |
| --- | --- | --- |
| `solar` | required | Solar production power sensor. |
| `grid` | required | Net grid power: positive when importing, negative when exporting. |
| `home` | solar + grid | Household consumption power sensor. |
| `hot_water` | none | Power sensor for the hot water system. |
| `pool` | none | Power sensor for the pool pump or circuit. |
| `aircon` | none | Power sensor for the air conditioner. Leave it out and the outdoor unit isn't drawn. |
| `aircon_climate` | none | Climate entity for the air conditioner, used to show its mode. |
| `panels` | none | Up to 11 per-panel power sensors, top row (6) first, then the bottom row (5). |
| `panel_max` | `400` | Panel rating in W, used to scale how brightly each panel glows. |
| `production_total` | none | Cumulative solar energy sensor, for the Solar today tile. |
| `import_total` | none | Cumulative grid import energy sensor, for the self-powered tile. |
| `export_total` | none | Cumulative grid export energy sensor. |
| `title` | `Energy` | Card title. |

Power sensors can report in W or kW. Energy sensors can be in any energy unit, because the card asks the recorder for kWh.

## Notes

- The panels are laid out as a top row of six and a bottom row of five. With fewer sensors, the remaining panels stay dark.
- The house, panels and flows are original inline SVG. No external images are loaded.

## Related projects

| Project | What it is |
| --- | --- |
| [alarm-mode-card](https://github.com/mycrouch/alarm-mode-card) | Alarm panel card with your own icons and labels for each mode |
| [airtouch-card](https://github.com/mycrouch/airtouch-card) | Ducted air-conditioning card for AirTouch 4 and 5 |
| [weather-console-card](https://github.com/mycrouch/weather-console-card) | Weather station console card |
| [irrigation-schedule-card](https://github.com/mycrouch/irrigation-schedule-card) | Irrigation schedule card |

## Licence

MIT © Jason Crouch
