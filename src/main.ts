import './style.css'
import { cardIdFromPath } from './route.ts'

// Phase 0 placeholder: proves /c/:id reaches the app. The real landing arrives in Phase 5.
const app = document.querySelector<HTMLElement>('#app')!
const id = cardIdFromPath(location.pathname)

const h1 = document.createElement('h1')
h1.textContent = 'Merry Christmas'
const p = document.createElement('p')
p.className = 'muted'
p.textContent = id ? `Card ${id}` : 'No card id in the link'
app.replaceChildren(h1, p)
