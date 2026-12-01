# Bundle dist/ into one HTML file for the claude.ai test page.
import glob, sys
js = open(glob.glob('dist/assets/*.js')[0]).read()
css = open(glob.glob('dist/assets/*.css')[0]).read()
assert '</script' not in js.lower()
open(sys.argv[1], 'w').write(f'''<title>Guan Dan Practice</title>
<meta name="apple-mobile-web-app-capable" content="yes">
<style>{css}</style>
<div id="root"></div>
<script type="module">{js}</script>
''')
