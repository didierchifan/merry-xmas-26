// Tailwind turns the @tailwind lines of src/app/slide/slide.css into the slide's utilities
// (tailwind.config.js). CSS without them, like src/style.css, passes through unchanged.
import tailwindcss from 'tailwindcss'

export default { plugins: [tailwindcss()] }
