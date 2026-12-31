# The website, thrl.ing

One static page, Lit 3 and TypeScript, with the light editor under `editor/`. It sets no cookies. The only thing it loads from elsewhere is a visit counter, [Plausible](https://plausible.io), from the address under `stats` in `site.json`; leave that empty to have none.

    npm ci            here, and once in ../thrl-converter: the site uses its sand and its file reader
    npm run dev       http://127.0.0.1:5210 (the editor's link works only after a build)
    npm run build     dist/, ready for any web server
    npm run drawings  makes the drawings again

- `site.json`: the name, the address, where the code is, and the ending of a drawing's file name (then run `npm run drawings`). Change them there and nowhere else, except for the headline in `index.html`, which plays on the name.
- `index.html`: the words. They are plain HTML, so the page can be read without JavaScript.
- `src/player.ts`: the table that draws. It shows a `.thrl` file with the editor's own code, so the sand and the light look the same.
- `src/file-demo.ts`: a file beside the table that draws it.
- `drawings/make.py`: the drawings are formulas, so nobody else's art is on the site. Don't add a drawing whose origin isn't clear.
- `src/light-walk.ts`: a finished drawing and a lamp to walk around it.
- Colors: at the top of `src/site.css`, for each field of the page, in light and dark. The editor keeps its own.

The gallery of shared drawings isn't built. It has its place in the page under "A place to share drawings".

## Putting it on a server

`npm run build`, then `deploy/deploy.sh user@host`. It copies `dist/` to `/srv/thrl.ing/releases/` and switches `current` to it, so a visitor
never sees half an update. The five newest stay there: to go back, point `current` at an older one. `deploy/nginx.conf` is the server's
side and `deploy/caddy.conf` the proxy's, which holds the certificate.
