# OpenDraw for the browser

A free image generation canvas for creative people. This repository serves the [OpenDraw website](https://opendraw.co/) and its [interactive drawing demo](https://opendraw.co/canvas/).

[Try the canvas](https://opendraw.co/canvas/) · [Watch the film](https://opendraw.co/opendraw.mp4) · [Open Source License](https://opendraw.co/license/)

![A blue sketch of a boat beside the red sail render from the film](art/result.jpg)

## What you can try

Start with the boat or make a new canvas. Sketch a subject, add a tag, place a light and connect a photo or direction with a Mod. **Export PNG** saves the drawing. **Example render** shows the prepared image from the film.

The demo stores drafts and photos in the current browser profile. Clearing site data removes them. The Mac app handles account sign-in and live image generation separately.

## Run locally

From the root of this checkout, use any static web server. With Python 3 installed, run

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

Open [the homepage](http://127.0.0.1:8000/), [the canvas](http://127.0.0.1:8000/canvas/) or [the license guide](http://127.0.0.1:8000/license/). No build, account or API key is required. Serve from the root because the pages share assets.

## Find your way around

| Location | Contents |
| --- | --- |
| `index.html`, `site.js`, `site.css` | Homepage, film player and interactive walkthrough |
| `canvas/` | Editor, drawing tools, sample scene, local storage and PNG export |
| `geometry.js`, `scene.js` | Geometry and scene data shared by the tools |
| `gallery.js`, `cloud.js`, `rotation.js` | Painting selection, particles and transitions |
| `license/` | A guide to the license for artists and developers |
| `art/`, `vendor/` | Example images, paintings and Manrope |

These files are the deployed browser edition. The JavaScript and CSS are readable and editable directly. The version strings on imports keep cached assets in sync. Remove or replace `CNAME` before deploying a fork to a different domain.

## License and credits

Copyright © 2026 OpenDraw contributors. OpenDraw’s original browser software is distributed under the [GNU AGPL, version 3 only](https://opendraw.co/LICENSE.txt) (`AGPL-3.0-only`), without warranty.

The [National Gallery of Art](https://www.nga.gov/terms-and-notices) provides the open-access paintings. See **Artwork credits** on the homepage for individual works. Manrope uses the [SIL Open Font License](https://opendraw.co/vendor/Manrope.LICENSE). The software license covers code. The film, example images and brand assets have separate rights.
