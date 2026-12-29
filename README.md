# Geodazi: GNSS and geodesy in the browser

[![Tests](https://github.com/DiyarGT94/gt94-rtk/actions/workflows/tests.yml/badge.svg)](https://github.com/DiyarGT94/gt94-rtk/actions/workflows/tests.yml)

**Project page:** https://diyargt94.github.io/p/2026-12-rtk-gnss/ · part of [GT94](https://diyargt94.github.io), the portfolio of Diyar Öztürk

**[Open the app](https://diyargt94.github.io/apps/rtk/)** · **[Try the phone screens](https://diyargt94.github.io/apps/rtk/phone.html)** · **[A report it wrote (PDF)](docs/ISTA-2025-358_report.pdf)**

Drop a receiver's raw file, get a coordinate and every step that led to it. Geodazi computes static points, baselines and RTK, adjusts networks, converts datums and plans the lines of a tractor. It asks what you want to find, says which files are missing and explains each choice. It is plain JavaScript without a library or a build step, in Turkish and English, and the files you open never leave your computer.

> **In development.** Check a result independently before you use it for official work or to guide a machine.

![The start page: a base, a tractor and a drone under the stars and satellites above Istanbul](docs/screenshots/start.jpg)

## How close does it get?

Same observation files, differences in millimetres.

| Comparison | East | North | Up | Repeated by a test here |
|---|---|---|---|---|
| Static point, 24 hours at ISTA − CSRS-PPP | 0.8 | 0.5 | −4.3 | yes |
| The same − AUSPOS | 1.0 | 3.4 | −11.6 | yes |
| CSRS-PPP − AUSPOS: how far the services are apart | 0.2 | 2.9 | −7.3 | |
| Static baseline of 3.3 km, one hour − RTKLIB | 1.3 | −0.3 | −3.6 | no, the data are not in this repository |
| u-blox F9P on a car roof − RTKLIB, root mean square | 7.3 | 9.6 | 14.1 | no, as above |

The app's page *Formulas and validation* holds the full list with the relations behind it ([`validation.json`](web/data/validation.json)).

## By topic

| Topic | What it does | Where |
|---|---|---|
| **A guided project** | Eight steps from a question to a report: goal, data, what is missing, set-up, hours to use, computation, checks, result | [`project.js`](web/js/ui/pages/project.js) |
| **Reading files** | RINEX 2 to 4, Hatanaka, SP3, CLK, ANTEX, IONEX, RTCM 3, Android GNSS logs, the reports of AUSPOS and CSRS-PPP; recognised by content, not by name | [`files.js`](web/js/core/files.js), [`rinex.js`](web/js/core/rinex.js), [`hatanaka.js`](web/js/core/hatanaka.js), [`rtcm3.js`](web/js/core/rtcm3.js) |
| **Static point** | Precise point positioning with a Kalman filter: GPS, GLONASS, Galileo; tides, antenna calibration, phase wind-up, zenith delay and gradients | [`ppp.js`](web/js/core/ppp.js), [`models.js`](web/js/core/models.js) |
| **Baseline and RTK** | Two receivers, static or moving; differenced between receivers, whole numbers found with LAMBDA | [`rel.js`](web/js/core/rel.js), [`lambda.js`](web/js/core/lambda.js) |
| **Point code** | A solved point as 30 characters: coordinate, datum, epoch, precision and antenna height. Typed in at the base; a wrong character is noticed | [`code.js`](web/js/core/code.js) |
| **Live network** | Base, tractor, drone and computer in one closed group: every packet sealed with AES-256-GCM, replays refused | [`link.js`](web/js/core/link.js), [`live.js`](web/js/core/live.js) |
| **A base that watches itself** | The change of its carrier phase shows a push within seconds (6 cm: noticed in all 40 attempts with enough satellites, spread over the day); every machine then loses its permission to drive | [`watch.js`](web/js/core/watch.js) |
| **Several bases and machines** | A separate solution for every base, compared with each other; distance between machines; a stop for all | [`fleet.js`](web/js/core/fleet.js) |
| **Networks** | GNSS baselines, directions and distances, traverse, levelling, station adjustment; outlier tests, error ellipses, limits of the Turkish regulation | [`adjust.js`](web/js/core/adjust.js), [`stats.js`](web/js/core/stats.js) |
| **Datums and heights** | ITRF realisations, TUREF, ED50, TM and UTM, Helmert; a local geoid as a polynomial, multiquadric or kriging surface | [`datum.js`](web/js/core/datum.js), [`geoid.js`](web/js/core/geoid.js) |
| **Atmosphere** | Saastamoinen and Hopfield side by side; water vapour from the GNSS delay | [`tropo.js`](web/js/core/tropo.js) |
| **Closed spaces** | Coordinates carried under a roof with a total station, a theodolite, a tape or a compass | [`indoor.js`](web/js/core/indoor.js) |
| **Field and flight plans** | Parallel lines, headlands, turns, no-go zones; GeoJSON, KML, CSV and QGroundControl | [`mission.js`](web/js/core/mission.js) |
| **Reports** | One description, four outputs: page, HTML, PDF and Excel, each written by the program's own small writer. A static point fills twelve pages, like the reports of the services | [`report.js`](web/js/core/report.js), [`ppp-pages.js`](web/js/core/ppp-pages.js), [`pdf.js`](web/js/core/pdf.js), [`xlsx.js`](web/js/core/xlsx.js) |

<p>
<img src="docs/screenshots/goal.jpg" width="49%" alt="The first step: what do you want to find?">
<img src="docs/screenshots/static-point.jpg" width="49%" alt="The last step: the coordinate, its point code and the report">
<img src="docs/screenshots/convergence.jpg" width="49%" alt="The solution settling over 24 hours, and the zenith delay beside that of CSRS-PPP">
<img src="docs/screenshots/network.jpg" width="49%" alt="A GNSS network with its error ellipses">
<img src="docs/screenshots/live-network.jpg" width="49%" alt="Two machines following their lines in the rehearsal">
<img src="docs/screenshots/phone.jpg" width="49%" alt="The screens of the phone app">
</p>

## From a file to a coordinate

```mermaid
flowchart LR
  O[Observations<br>RINEX] --> S[Choose signals<br>find cycle slips]
  P[(IGS orbits<br>and clocks)] --> M
  S --> M[Models<br>tides, antennas, relativity,<br>wind-up, troposphere]
  M --> K[Kalman filter<br>position, clock, delay,<br>ambiguities] --> X[ITRF2020 at the<br>day of measurement]
  X --> T[TUREF, TM, UTM] --> R[Report]
  B[Second receiver] --> D[Differences] --> L[Whole numbers<br>LAMBDA] --> N[Network adjustment] --> T
  M --> D
```

## Was a wrong position ever allowed to steer?

The rehearsal moves a machine by calculation over the real observations of a day, so the true position is known at every second. A position may steer only when the ambiguities are whole numbers, a second solution started from nothing finds the same place, the machine's own carrier phase confirms how far it moved, the base stands still, and the estimated error stays under 6 cm.

The whole day, 78,181 seconds with a position (`node tools/rehearsal.mjs day`):

| Case | Fixed | Fixed, but over 10 cm wrong | Allowed to steer | of these over 10 cm wrong | Largest error while allowed |
|---|---|---|---|---|---|
| Healthy data | 95.0 % | 0 | 95.0 % | 0 | 3.9 cm |
| A cycle slip every 7 s that the receiver does not report | 95.0 % | 0 | 95.0 % | 0 | 2.8 cm |
| Faulty Doppler | 55.1 % | 461 | 38.3 % | 0 | 3.9 cm |

2,400 seconds from noon (`node tools/rehearsal.mjs`):

| Case | Fixed | Fixed, but over 10 cm wrong | Allowed to steer | of these over 10 cm wrong | Largest error while allowed |
|---|---|---|---|---|---|
| Healthy data | 99.8 % | 0 | 99.5 % | 0 | 0.9 cm |
| A cycle slip every 7 s that the receiver does not report | 99.8 % | 0 | 99.5 % | 0 | 1.1 cm |
| Stop and start every 20 s, 1.2 m/s | 99.8 % | 0 | 96.6 % | 0 | 0.9 cm |
| Stop and start every 20 s, 5 m/s | 99.8 % | 0 | 96.5 % | 0 | 1.0 cm |
| Faulty Doppler | 45.2 % | 28 | 18.1 % | 0 | 1.7 cm |
| Slips and three times the noise (code 0.75 m, phase 9 mm) | 99.8 % | 0 | 80.7 % | 0 | 2.7 cm |
| Slips and five times the noise (code 1.25 m, phase 15 mm) | 59.7 % | 3 | 0.9 % | 0 | 4.2 cm |

An earlier version did allow one wrong position: 43 cm off, for a single second of the faulty Doppler. A confirmation stayed valid while the solution jumped to other whole numbers. The check with the carrier phase came out of that, and [`permission.test.mjs`](test/permission.test.mjs) repeats this second at every change.

The limits are known. With three and five times the noise the base takes its own noise for a movement and ends the permission: safe, but no work gets done. Most of the missing 5 % of the whole day falls into the first five hours, in which the station recorded few satellites, at times only two to four. In the field, reflections and shading come on top, and no machine is steered with this yet.

## Tests

`npm test` runs 33 tests in about half a minute, with Node 22 and nothing to install:

- the static point against [CSRS-PPP](https://webapp.csrs-scrs.nrcan-rncan.gc.ca/geod/tools-outils/ppp.php) and [AUSPOS](https://gnss.ga.gov.au/auspos),
- the mapping function and the solid Earth tide against the test cases printed in the IERS Conventions software,
- the integer search against the textbook example of de Jonge and Tiberius,
- networks and transformations against numbers computed separately with numpy and PROJ,
- RTCM messages and sealed packets, there and back, with a wrong bit, a wrong code and a replay,
- the point code with each of the 930 possible single typing errors,
- drives in the rehearsal: healthy, with slips, with a base that is pushed, and with a faulty Doppler.

## Run it yourself

Any static host will do; the app is the folder [`web/`](web).

```bash
npm test
npm run serve        # http://localhost:8080
```

**What leaves your computer:** nothing by itself. The map asks OpenStreetMap for tiles when you switch its background on, and *Fetch the forecast* sends one latitude and longitude to Open-Meteo. The live network connects only to the relay whose address you enter.

**Not in this repository:** the Android app, the helper for the computer and the small server that carry the live network and send reports by e-mail, and an NTRIP client for the corrections of public stations.

## Sources and licences

Made by Diyar Öztürk, student of Geomatics Engineering at Istanbul Technical University, together with Claude, Anthropic's AI model. My own code is not under an open licence yet; see [`LICENSE.md`](LICENSE.md).

| Part | Origin | Licence |
|---|---|---|
| Integer search in `lambda.js` | adapted from [RTKLIB](https://github.com/tomojitakasu/RTKLIB), T. Takasu | [BSD 2-Clause](web/licences/RTKLIB.txt) |
| Solid Earth tide, GMF and GPT in `models.js` | derived from the IERS Conventions software; not IERS software | [IERS Conventions Software License](web/licences/IERS-Conventions.txt) |
| Example day | station ISTA of the [IGS](https://igs.org); IGS final orbits; CSRS-PPP result of Natural Resources Canada; ITRF2020 of the IGN | open data, cite the source |
| Antenna calibrations | igs20.atx, IGS | open data |
| Geoid | EGM96, NGA and NASA | public domain |
| Star map | [d3-celestial](https://github.com/ofrohn/d3-celestial), O. Frohn | [BSD 3-Clause](web/licences/d3-celestial.txt) |
| Typefaces | Archivo, Source Serif 4 | [SIL OFL 1.1](web/assets/fonts) |
