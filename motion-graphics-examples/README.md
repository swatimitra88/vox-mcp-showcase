# Creating motion graphics with Claude and Remotion

[Remotion](https://remotion.dev) turns React components into video. That means an animation can be described in plain English, written as code with Claude as the coding assistant, previewed in the browser and rendered to MP4.

## The workflow

1. Describe the scene in plain English
2. Claude writes the React, Remotion and TypeScript component
3. Preview it in Remotion Studio and note what needs fixing
4. Describe the fix; Claude updates the code
5. Repeat until it looks right, then render

## Example: animated flight globe

`FlightGlobe` (9 seconds, 1920×1080, 30fps) shows a flight from Mumbai to New York on a rotating globe, with real country borders, a great-circle route that draws itself, a plane, city pins, a star field and an information card.

The prompt that started it:

> Create a Remotion composition showing a globe rotating from Mumbai to New York City. Use real country data from world-atlas, ocean in Google Maps blue, white countries with borders, a red dashed flight arc that draws as the globe rotates, Google Maps-style teardrop pins for both cities with drop shadow, and a smooth easeInOutCubic rotation. The Mumbai pin should fade out before going behind the globe. Add a star field background, a plane icon traveling the arc, and a flight info card at the bottom. 1920×1080, 30fps, 9 seconds.

Built with `d3-geo` (orthographic projection and great-circle routes), `world-atlas` and `topojson-client`, drawn in SVG.

The second example, `MyComp`, is a 5-second title card: "New York City, 1905".

## Run it

Needs Node.js 18 or higher.

```bash
npm install
npm run dev                          # preview in the browser
npx remotion render FlightGlobe      # MP4
npx remotion render FlightGlobe --codec=gif
npx remotion still FlightGlobe --frame=135
```

## Change the cities

In `src/FlightGlobe.tsx`, edit the two coordinates (longitude, latitude), then the information card text near the end of the file:

```tsx
const MUMBAI: [number, number] = [72.8777, 18.9402];
const NEW_YORK: [number, number] = [-74.006, 40.7128];
```

## What else this approach can make

Title cards, lower thirds, scene transitions, captions, animated maps and timelines, counting statistics and charts, before-and-after comparisons, audio waveforms and social clips.

Remotion is free for individuals and teams of up to 3; larger companies need a [Remotion licence](https://remotion.dev/license).
