# 書法 Calligraphy Practice

A static, offline web app for practising Chinese calligraphy with a pen. Built for the Galaxy Tab S10 Ultra and S Pen; works in any modern browser.

- **Seven styles:** 楷書, 顏楷, 行書, 草書, 草韻 (Ming cursive models), 隸書, 篆書
- **Four ways to copy:** trace over the model (描紅), follow its outline (雙鉤), copy beside it (臨帖), write from memory (背臨). Hold *Compare* to lay the model over your ink.
- **Brush:** pen pressure, a trailing brush tip, dry-brush 飛白. Touch is ignored once a pen is used. The pen button erases.
- **Meaning:** pinyin or zhuyin (注音), mainland or Taiwan standard, and translation for each line, dictionary, origin and stroke order for each character
- **65 texts:** first strokes, mottos, Tang and Song poems, 千字文 (complete), 蘭亭集序, 心經, 論語, Daoist scriptures (道德經, 清靜經, 陰符經, 心印經, 莊子), Buddhist sutras (心經, 金剛經, 普門品, 阿彌陀經, 六祖壇經) and more, plus your own
- **Private:** writing, texts and settings stay in the browser (IndexedDB and localStorage). Back up, restore or clear it in Settings.

## Develop

    npm install
    npm run dev              # http://localhost:5173/shufa/
    npm test && npm run typecheck
    npm run verify-sources   # checks data/library.txt against Chinese Wikisource

Add texts in `data/library.txt` and odd readings in `data/pinyin-overrides.txt`, then rebuild `public/data` with `scripts/build-data.py` (see its header) and give each changed file a new number in `NEWER` in `src/data.ts`: devices keep data files for good.

Pushing to `main` deploys to GitHub Pages. Sources and licences: [CREDITS](public/CREDITS.txt). App code: MIT.
