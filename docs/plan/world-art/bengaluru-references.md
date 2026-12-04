# Bengaluru 2.5D — art-direction reference pack (W14, D-118)

> Collected 2026-12-04 for the real-city drive map (`/world/drive`, district `blr-mgroad`). Shapes, colours, proportions, street furniture and landmark silhouettes reproducible with extruded boxes + a few primitives (cylinders, domes, pitched roofs) on canvas. URLs are Wikipedia / Wikimedia Commons unless noted (freely licensed); **nothing is downloaded into the repo** — the renderer is procedural (D-086). Hex values are inferences from captions and page text, not sampled: starting points, not truth. "(unverified)" marks details the pages did not confirm. Commons file URL pattern: `https://commons.wikimedia.org/wiki/File:<filename>`.

## 1. Central Bengaluru landmarks (MG Road / Cubbon Park / Vidhana Soudha)

**Vidhana Soudha** — https://en.wikipedia.org/wiki/Vidhana_Soudha · https://commons.wikimedia.org/wiki/Category:Vidhana_Soudha (`Top_view_of_Vidhana_Soudha_in_Bangalore.jpg`, `Fromt_elevation_of_Vidhan_Soudha.jpg`, `Domes,_Vidhana_Soudha_(02).jpg`)

- Silhouette: long low 4-storey neo-Dravidian block, ~213 m N–S × ~107 m E–W, 46–53 m to the top of the dome; central dome (18 m dia) on a square drum over a 12-column portico reached by a broad flight of steps; corner pavilions carry smaller domes (4 corner domes; the Legislature site counts 6 — 4 front, 2 rear). Metallic kalashas on the domes; four-headed lion above the portico.
- Colours: grey-white Bengaluru granite `#B9B5A8`, pink Magadi granite trim `#C9A6A0`, black granite base `#3A3A3A`; floodlit warm amber at night.
- Renderer: rectangle with projecting central and corner bays; 4 floors ≈ 24 m; 1-floor square drum + hemisphere centred; 4 small drum+hemispheres at the corners; a colonnade strip (dark vertical lines) on the front face; wide stepped plinth. Lawn block facing Attara Kacheri across Dr Ambedkar Veedhi.

**Attara Kacheri (Karnataka High Court)** — https://en.wikipedia.org/wiki/Karnataka_High_Court · `High_Court_of_Karnataka.jpg`

- Silhouette: 2-storey Greco-Roman (1864–68), very long symmetrical block, central pedimented portico, Corinthian colonnades, end pavilions, low-pitched roof.
- Colours: oxide red `#A3452E` with cream trim `#EDE6D6`; dark grey roof.
- Renderer: long thin rectangle (~2:9), 2 floors ≈ 12 m, red walls, cream column strip on both long faces, small triangular pediment at centre. The red-vs-grey pair with Vidhana Soudha is the single most legible "you are in Bengaluru" composition.

**Cubbon Park + State Central Library** — https://en.wikipedia.org/wiki/Cubbon_Park · `Cubbon_Park_W.jpg`, `State_Central_Library,_Bangalore.jpg`, `Stage-3-cubbon_park-bangalore-India.jpg` (bandstand)

- ~300 acres, motorable internal roads; araucaria, silver oak, rain tree, Java fig, bamboo; gulmohar-lined Cubbon Park Road. Dense canopy, lawns, red-earth paths.
- Library (1915): 2-storey red neoclassical with gables and columns, white trim, in a rose garden. Octagonal cast-iron bandstand.
- Renderer: park = large polygon, dark-green canopy blobs (radii 6–14 m) over mid-green `#4F7A3A`, thin tan paths `#C8B48A`; library = small red box with gabled roof; bandstand = octagon prism + low cone.

**UB City** — https://en.wikipedia.org/wiki/UB_City · https://www.skyscrapercenter.com/building/ub-tower/13883 · `UBtowers.jpg`, `Canberra_Tower_UB_City_Bangalore.jpg`

- Cluster on Vittal Mallya Road (2004–08): UB Tower 123 m / 20 fl (stepped glass top, helipad), Concorde ~115 m / 20 fl, Canberra 105 m / ~17 fl, Comet ~11 fl; 2-storey luxury-retail podium with plaza. In OSM as the named towers Canberra / Concorde / Comet (height 60 tagged — too low; override).
- Colours: grey-green glass `#7F9AA6`, bronze mullions `#4A4A48`, golden uplighting at night.
- Renderer: 3–4 tall glass boxes on a shared podium; UB Tower gets a 2-step setback and a small flat disc.

**Public Utility Building** — https://en.wikipedia.org/wiki/Public_Utility_Building · `Public_Utility_Building_Bangalore.jpg`

- 106 m / 25 fl plain 1970s concrete slab tower directly on MG Road — tallest thing on the boulevard. Off-white `#C9C4B8`, dark strip windows. Renderer: one tall thin box with horizontal window bands. Cheap, high recognition.

**MG Road boulevard + Namma Metro (Purple Line) + MG Road station + Rangoli** — https://en.wikipedia.org/wiki/Mahatma_Gandhi_Road,_Bangalore · https://en.wikipedia.org/wiki/Mahatma_Gandhi_Road_metro_station_(Bengaluru) · https://en.wikipedia.org/wiki/Rangoli_Metro_Art_Center · https://en.wikipedia.org/wiki/Purple_Line_(Namma_Metro) · `MG_Road,_Bangalore_(2025).jpg`, `MG_Road_Metro_Station,_Bangalore.jpg`, `Namma_Metro's_Purple_Line_trainset.jpg`, `Bangalore_Metro_2.jpg`

- MG Road runs E–W from Trinity Circle to Anil Kumble Circle. North side = the elevated viaduct with the Rangoli art centre under it (galleries, bougainvillea walkway); south side = continuous 3–6 storey commercial frontage.
- Metro: elevated here (underground only at Cubbon Park, Vidhana Soudha, Central College, Majestic). Single central piers ~28 m apart carrying a box-girder deck ≈ 12–14 m above the road (unverified). MG Road and Trinity stations = elevated boxes straddling the viaduct. 6-car trains ≈ 125 m; stainless body with a line-colour band (Purple `#6A2C91`, Green `#2E8B57`, Yellow `#F2C230`, Pink `#E0609A`).
- Renderer: ~30 m road ribbon with a pier line down the north verge, grey deck `#A8A8A4` with a thin purple parapet stripe, station = long box over the deck with a translucent barrel roof; trains = thin silver rods with a purple stripe. Rain trees / gulmohars on the south footpath.

**Church Street** — https://en.wikipedia.org/wiki/Church_Street,_Bangalore · `Bangalore_Church_street_trees_3.jpg`

- ~750 m parallel to MG Road (Brigade Rd → St Mark's Rd). Granite cobbles in Kasuti pattern, wide footpaths, bollards, cafés, bookshops; pedestrianised pilot 2020–21.
- Colours: charcoal setts `#6E6E6A` with lighter pattern `#9A9A94`, black bollards, colourful fascias, string lights. Renderer: narrow lane (~12 m), cobble texture, no median, 2–4 storey buildings with awnings — the slow zone.

**Brigade Road** — https://en.wikipedia.org/wiki/Brigade_Road · `Brigade_Road_Bengaluru.jpg`, `Sapper_War_Memorial.jpg`

- One-way N→S from MG Road to Residency/Hosur Road; 3–6 storey mixed-use with large illuminated signboards; Samsung Opera House (cream Victorian), St Patrick's Church (white, spire), Sapper War Memorial (obelisk) at the MG Road end. Renderer: ~18 m carriageway, a signage layer (coloured rectangles at 1st-floor height).

**Commercial Street** — https://en.wikipedia.org/wiki/Commercial_Street,_Bangalore · `Commercial_Street,_Bangalore,_India.jpg`

- Narrow (~10–12 m) bazaar street; wall-to-wall 2–4 storey shops with layered signboards, side lanes. Whitewashed uppers `#E8E4DA`. Renderer: narrowest, busiest tile; pedestrians, autos, no median.

**Trinity Circle + Holy Trinity Church** — https://en.wikipedia.org/wiki/Holy_Trinity_Church,_Bangalore

- East end of MG Road; elevated Trinity station overhead. Church (1851): white nave, tall square tower with pinnacles, columned portico, walled compound. White `#F2EFE6`, grey roof. Renderer: nave box + square tower with 4 pinnacles; roundabout with the viaduct curving over.

**Bangalore Palace** — https://en.wikipedia.org/wiki/Bangalore_Palace — Tudor Revival stone block with fortified corner towers, battlements, Gothic windows; buff stone `#B8A98E`, red-brown roof `#7A4A3A` (unverified). Renderer: H footprint, 2 floors, 4 crenellated towers taller than the block. (Outside the MG Road district.)

**Lalbagh Glass House** — https://en.wikipedia.org/wiki/Lal_Bagh — 1889 cast-iron conservatory, cruciform, barrel-vaulted glass with higher central vault, white frame; lawn + fountain; the gneiss rock with the Kempegowda tower; the lake. White `#F0EEE8`, pale glass `#C7DDE0`, rock `#8E8578`. Renderer: cross of 3 half-cylinders on a low plinth, translucent fill. (Later district.)

**Bull Temple** — https://en.wikipedia.org/wiki/Bull_Temple — Vijayanagara stone temple with a squat stepped vimana; black monolithic Nandi; grey granite `#9A948A`, saffron/white striped walls `#D9532B` / `#F2F2F2`. Renderer: square box + stepped pyramid tower. (Later district.)

**ISKCON Bangalore** — https://en.wikipedia.org/wiki/ISKCON_Temple_Bangalore — white mass with pyramidal glass skylight, stacked gopuram towers, gold kalash and flag-mast; white `#F3F0E8`, gold `#D4A72C`, blue glass `#5C8CB5`. (Later district.)

**M. Chinnaswamy Stadium** — https://en.wikipedia.org/wiki/M._Chinnaswamy_Stadium · `Chinnaswamy_Stadium.jpg`

- 40,000-seat oval between Cubbon Rd, Queen's Rd and MG Road. Concrete 2–3 tier stands, tall floodlight masts, solar roof on the east stand. Pale concrete `#CFCBC2`, green oval `#3E8A3A`. Renderer: ring (~190 × 160 m) extruded ~25 m with a green ellipse inside; 4 thin masts. In OSM as `leisure=stadium` way 28126916.

**Bangalore Turf Club** — https://bangaloreraces.com/Club/AboutBtc — ~85 acres on Race Course Road: oval turf track `#5B8C3E`, sand ring `#C4A377`, white rails, one long low cream grandstand `#E6E0D0`.

## 2. Koramangala and Indiranagar (next districts)

**Koramangala** — https://en.wikipedia.org/wiki/Koramangala · `Koramangala_Junction.JPG`, `Sony_signal_Koramangala.jpg`, `BDA_Shopping_Complex_in_Koramangala.JPG`

- 8 blocks; Blocks 1–4 split from 5–8 by Inner Ring Road; Hosur Road (W), Sarjapur Road (S). Grid of numbered Mains/Crosses, tree-lined boulevards, bungalows turned startup offices, cafés, PGs.
- **80 Feet Road** (≈24 m, 4 lanes) and **100 Feet Road** (≈30 m) meet at **Sony World Junction** — a plain signalised crossroads; the Ejipura–Koramangala flyover (piers, barricades) over 80 Feet Road is current reality.
- **Forum Mall (Nexus Koramangala)** — https://en.wikipedia.org/wiki/Nexus_Mall_(Koramangala): 2004, Hosur Road; ~5-storey box with a curved glass/metal entrance canopy, big LED hoardings, multi-level car park. Beige stone `#D6CBB5`, blue-grey glass, red PVR signage.
- Typical building: 3–4 storey RCC frame; ground-floor shop with roll shutters + full-width backlit signboard; upper floors with balconies; black water drums and dish antennas on flat roofs, parapets. Cream `#EDE7DA`, pastel yellow `#E9D9A0`, terracotta `#C77D5A`, grey plaster `#A9A49A`.

**Indiranagar** — https://en.wikipedia.org/wiki/Indiranagar,_Bengaluru · `Shop_on_the_Indiranagr_High_Street.JPG`

- BDA layout of bungalows; **100 Feet Road** (≈30 m) and **CMH Road** semi-commercial (boutiques, pubs, microbreweries in converted 2–3 storey houses); **12th Main** = restaurant row. Purple Line viaduct over CMH Road to the elevated Indiranagar station.
- Residential crosses: 9–12 m lanes, compound walls with gates, rain trees and gulmohars meeting overhead, parked cars both sides, speed breakers.
- Renderer: residential tile = small 2-storey boxes with Mangalore-tile pitched or flat roofs behind walls, big canopy spheres over the lane; high-street tile = 3–4 storey boxes flush to the footpath, signage layer, glass fronts.

## 3. Street character

**BMTC buses** — https://en.wikipedia.org/wiki/Bangalore_Metropolitan_Transport_Corporation · `Bengaluru_Sarige.jpg`, `BMTC_Volvo_4530.jpg`, `Switch_Astra.jpg`

- Ordinary "Bengaluru Sarige": dark blue + white `#1F4E9C` / `#F2F2F2`; newer turquoise + white `#4FA3C7`. AC Vajra Volvos light blue `#8FC1E3`. Electric Astra turquoise `#2BB3B1`. Renderer: 12 × 2.5 × 3.2 m box, blue/white split, route board strip at the front.

**Auto-rickshaws** — https://en.wikipedia.org/wiki/Auto_rickshaw (`BangaloreRickshaw.jpg`) · https://www.deccanherald.com/india/karnataka/bengaluru/transport-dept-cracks-the-whip-on-citys-most-colourful-autos-3635951

- Bengaluru autos: **black body + yellow hood** (`#1C1C1C` / `#F5C518`) — the signature; new permits only for **green autos** (`#2F8F46` body, yellow hood). Bajaj RE ≈ 2.6 × 1.3 × 1.7 m. Renderer: tiny box with a rounded yellow top, black lower half; green variant; swarms at signals.

**Namma Metro trains** — see §1: silver body, line-colour band; 6 cars ≈ 125 m.

**Traffic signals and junction markings** — https://www.thenewsminute.com/article/don-t-know-what-yellow-grids-bengaluru-s-traffic-junctions-mean-time-pay-attention-59450

- 3-aspect vertical heads, black housing, yellow back-plate, LED countdown timers at CBD signals, grey galvanised poles. Junction boxes painted **yellow chequered grids and zig-zag lines** (`#F2C230` on asphalt) — very Bengaluru-specific, cheap to draw.

**Footpaths, kerbs, medians** — https://www.deccanherald.com/india/karnataka/divided-roads-risky-walks-649127-1968920 · https://citizenmatters.in/?p=9492

- Kerbstones painted **alternating black and yellow** (`#1E1E1E` / `#F2C230`) on arterials; medians = precast blocks with black/yellow stripes or low walls with shrubs/palms. Footpaths: grey interlocking pavers `#9C9A94`; TenderSURE roads (Church St, St Mark's, Vittal Mallya, Richmond, Residency) have granite kerbs, uniform paving, bollards. Yellow tactile tiles at metro stations.
- Street lights: grey poles ~9–10 m with single/double cobra-head LED arms on medians; older black cast poles on Cubbon Park roads.

**Road widths**: 100 Feet Rd ≈ 30 m, 80 Feet Rd ≈ 24 m, MG Road ≈ 30 m incl. viaduct, Brigade Rd ≈ 18 m, Church St ≈ 12 m, residential Mains 12–15 m, Crosses 9–12 m. Asphalt `#4A4A48` worn to `#6B6B66`; faded white dashed lane lines.

**"Bengaluru traffic"** — https://en.wikipedia.org/wiki/Transport_in_Bengaluru: among the most congested anywhere; autos, two-wheelers (lots), hatchbacks, BMTC buses interlocked at signals. Renderer: high density, slow lane speeds, two-wheelers filtering between cars.

## 4. Seasonal / atmosphere

- **Pink Tabebuia rosea** ("Bengaluru cherry blossom"), Jan–Mar — pale pink `#F3B6CB`, leafless crowns, petal carpets on footpaths.
- **Jacaranda** — violet-blue `#8A7BC8`, Mar–Apr, up to 20 m.
- **Gulmohar** — scarlet `#E0442B`, Apr–Jun, wide flat crown 5–12 m; lines Cubbon Park Road.
- **Rain tree** — the default avenue tree: umbrella crown 15–25 m tall, up to 30 m spread; the canopy that closes over 80 Feet Road and the Indiranagar lanes.
- **Yellow Tabebuia / copper pod** `#F2C230` Apr–May; **African tulip** orange Aug–Dec.
- **Light**: elevation ~920 m, cooler/clearer than coastal India. Monsoon Jun–Sep = 66–84 % overcast, soft grey diffuse light `#B9C0C6`, wet asphalt with reflections; Nov–Feb = clear mornings, fog, crisp long shadows; golden hour low and strong (`#F2B35C` on granite and cream walls) Dec–Jan.

## Palette (renderer tokens; the six app themes still colour the UI — these are the CITY's own colours, applied through a per-theme tint)

| Token                    | Use                            | Hex                   |
| ------------------------ | ------------------------------ | --------------------- |
| asphalt                  | arterials                      | `#4A4A48`             |
| asphalt-worn             | lanes                          | `#6B6B66`             |
| paver-grey               | footpaths                      | `#9C9A94`             |
| kerb-yellow / kerb-black | kerbs, medians, junction grids | `#F2C230` / `#1E1E1E` |
| wall-cream               | typical walls                  | `#EDE7DA`             |
| wall-ochre               | older houses                   | `#E9D9A0`             |
| roof-slab                | flat RCC roofs                 | `#B5B0A6`             |
| roof-tile                | Mangalore-tile bungalows       | `#9C4F3A`             |
| canopy-green             | rain tree / ficus              | `#3F6B35`             |
| lawn-green               | parks, turf                    | `#5B8C3E`             |
| water                    | lakes                          | `#6E8FA3`             |
| granite-grey             | Vidhana Soudha                 | `#B9B5A8`             |
| heritage-red             | Attara Kacheri, Library        | `#A3452E`             |
| metro-purple             | Purple Line                    | `#6A2C91`             |
| bmtc-blue                | buses                          | `#1F4E9C`             |
| auto-yellow              | auto hoods                     | `#F5C518`             |

## Top 10 to build first — Chapter 1 district (MG Road / Cubbon Park)

1. **Vidhana Soudha** — grey box + central dome + 4 corner domes; instant identity.
2. **Attara Kacheri** — long red 2-storey slab opposite; the red/grey pair.
3. **Cubbon Park canopy** — dark-green blob field, tan paths, small red Library box.
4. **MG Road viaduct + MG Road station** — pier line, grey deck with purple stripe, station box; moving silver trains.
5. **Public Utility Building** — one tall plain slab anchoring MG Road's skyline.
6. **UB City cluster** — 3–4 glass towers on a podium, helipad disc.
7. **Chinnaswamy Stadium** — oval ring + green infield + 4 floodlight masts.
8. **Church Street** — cobbled lane texture, bollards, café awnings (slow zone).
9. **Brigade Road / Commercial Street signage layer** — generic 3–5 storey boxes with coloured fascia strips; reusable citywide.
10. **Street kit** — black/yellow kerbs, yellow junction grids, 3-aspect signals, grey light poles, auto-rickshaw (black+yellow, green variant) and BMTC blue/white bus sprites, rain-tree canopy sprite with gulmohar/tabebuia/jacaranda colour variants.

**Unverified (general knowledge only):** UB Tower crown shape, metro deck height, exact Purple Line livery, Turf Club grandstand position, Commercial Street paving status, Bangalore Palace roof colour.
