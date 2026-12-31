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

- `drawings/index.html`, `src/directory.ts`: the directory of shared drawings, at `/drawings/`. See below.

## Shared drawings

People send them to [thrl-drawings](https://github.com/mattbaylor/thrl-drawings) as pull requests. What is merged there is approved.

- `shared/`: the check, one program for both places that run it: that repository's workflow and this website's server. `npm run check:drawings` makes
  `dist-check/check.mjs`, which needs only Node. The licenses and the sentence about each are in `../thrl-converter/src/core/licenses.ts`, and in that repository's README.
- The server fetches the merged files every five minutes, checks them again and serves the good ones under `/files/`, with an `index.json` made from their own
  header lines. It checks again because a pull request can change the check that runs on it. `deploy/drawings/install.sh user@host` sets that up.
- `index.json` is a list like the one a table gives of its own files, plus what each file says of itself. Any page may read it and the files, so a table's page can offer them later.
- The page searches in the index, and reads a file itself when its card comes into view, to draw its picture. The card, the picture and the search come from the shared parts in `thrl-converter`.
- The editor may not fetch anything, so the directory hands it a file through the browser: `thrl-converter/src/ui/handed.ts`.

To see the directory here, or to look at a drawing before you approve it: `DRAWINGS=../../thrl-drawings/drawings npm run files`, then `npm run dev` and `/drawings/`.

## Putting it on a server

`npm run build`, then `deploy/deploy.sh user@host`. It copies `dist/` to `/srv/thrl.ing/releases/` and switches `current` to it, so a visitor
never sees half an update. The five newest stay there: to go back, point `current` at an older one. `deploy/nginx.conf` is the server's
side and `deploy/caddy.conf` the proxy's, which holds the certificate.
