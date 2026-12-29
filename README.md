# OpenDraw for the browser

A free image generation canvas for creative people. This repository serves the [OpenDraw website](https://opendraw.co/) and its [interactive drawing demo](https://opendraw.co/canvas/).

[Try the canvas](https://opendraw.co/canvas/) · [Watch the film](https://opendraw.co/opendraw.mp4)

![A blue sketch of a boat beside the red sail render from the film](art/result.jpg)

## What you can try

Start with the boat or make a new canvas. Sketch a subject, add a tag, place a light and connect a photo or direction with a Mod. **Export PNG** saves the drawing. Switch to **Render** on the Red Sail frame to see the prepared image from the film.

The demo stores drafts and photos in the current browser profile. Clearing site data removes them. OpenDraw is free to use. In the Mac app, image generation uses the signed-in ChatGPT account’s Codex allowance on eligible plans.

## Run locally

From the root of this checkout, use any static web server. With Python 3 installed, run

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

Open [the homepage](http://127.0.0.1:8000/) or [the canvas](http://127.0.0.1:8000/canvas/). No build, account or API key is required. Serve from the root because the pages share assets.

## Find your way around

| Location | Contents |
| --- | --- |
| `index.html`, `site.js`, `site.css` | Homepage, film player and interactive walkthrough |
| `canvas/` | Editor, drawing tools, sample scene, local storage and PNG export |
| `geometry.js`, `scene.js` | Geometry and scene data shared by the tools |
| `gallery.js`, `cloud.js`, `rotation.js` | Painting selection, particles and transitions |
| `art/`, `vendor/` | Example images, paintings and Manrope |

This repository contains the deployed website and browser demo. The Mac app lives in a separate private repository.

## Credits

Copyright © 2026 OpenDraw contributors. Earlier releases retain their original terms.

The [National Gallery of Art](https://www.nga.gov/terms-and-notices) provides the open-access paintings. See **Artwork credits** on the homepage for individual works. Manrope uses the [SIL Open Font License](https://opendraw.co/vendor/Manrope.LICENSE). The film, example images and brand assets have separate rights.
