/**
 * Debug page. `debug.html` is the tracking view; `debug.html?view=tree` is the tree lab.
 */
import './debug.css'

const view = new URLSearchParams(location.search).get('view')
if (view === 'tree') void import('./treeLab.ts')
else void import('./trackingView.ts')
