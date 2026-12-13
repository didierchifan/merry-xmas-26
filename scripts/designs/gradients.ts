/**
 * The 30 card backgrounds: gradient definitions copied unchanged from Aura
 * (https://auragradients.vercel.app, source https://github.com/CristianOlivera1/Aura, lib/gradients.ts),
 * in the order they were picked. Rendered the way Aura renders them: see render.ts.
 *
 * MIT License
 *
 * Copyright (c) 2026 CristianOlivera1
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */

export interface AuraLayer {
  /** A CSS background-image value. */
  background: string
  blendMode: string
  /** Blur in Aura's thumbnail px; scaled up for a full-size render. */
  blur: number
  opacity?: number
  backgroundSize?: string
}

export interface AuraGradient {
  id: string
  name: string
  /** Light gradients are drawn on Aura's light backdrop, with their blend modes turned into multiply. */
  dark: boolean
  /** Aura's suggested text colour. */
  text: string
  grain: boolean
  layers: AuraLayer[]
}

export const GRADIENTS: AuraGradient[] = [
  {
    id: 'midnight-sapphire',
    name: 'Midnight Sapphire',
    dark: false,
    text: '#c8d4ff',
    grain: false,
    layers: [
      {
        background:
          'linear-gradient(rgba(0,0,0,0) 0%, rgba(61,90,255,0.12) 28%, rgb(255,255,255) 18%, rgb(45,55,135) 68%, rgb(20,25,60) 100%)',
        blendMode: 'hard-light',
        blur: 36,
      },
      {
        background:
          'linear-gradient(rgba(0,0,0,0) 0%, rgba(61,90,255,0.22) 34%, rgb(255,255,255) 66%, rgb(45,55,135) 82%, rgb(20,25,60) 100%)',
        blendMode: 'soft-light',
        blur: 36,
      },
    ],
  },
  {
    id: 'aurora-borealis',
    name: 'Aurora Borealis',
    dark: true,
    text: '#e1fff6',
    grain: true,
    layers: [
      {
        background:
          'linear-gradient(154deg, transparent 18%, rgba(12,72,61,0.06) 29%, rgba(0,229,255,0.40) 36%, rgb(255,255,255) 42%, rgba(73,207,158,0.32) 48%, rgba(38,158,119,0.22) 55%, rgba(0,183,255,0.30) 62%, rgba(15,76,65,0.08) 68%, transparent 82%)',
        blendMode: 'screen',
        blur: 34,
        opacity: 1,
      },
      {
        background:
          'linear-gradient(128deg, transparent 28%, rgba(15,82,96,0.06) 38%, rgba(0,183,255,0.35) 43%, rgb(255,255,255) 48%, rgba(68,197,185,0.22) 52%, rgba(0,229,255,0.25) 57%, rgba(25,105,112,0.10) 62%, transparent 76%)',
        blendMode: 'screen',
        blur: 30,
        opacity: 0.9,
      },
      {
        background:
          'radial-gradient(ellipse 78% 20% at 51% 53%, rgba(65,183,155,0.24) 0%, rgba(30,102,91,0.10) 45%, transparent 82%)',
        blendMode: 'screen',
        blur: 28,
        opacity: 0.9,
      },
      {
        background:
          'radial-gradient(ellipse 48% 9% at 52% 50%, rgba(190,255,226,0.14) 0%, rgba(91,195,163,0.06) 45%, transparent 80%)',
        blendMode: 'screen',
        blur: 70,
        opacity: 1,
      },
      {
        background:
          'linear-gradient(to top, rgba(1,5,13,0.90) 0%, rgba(2,7,16,0.58) 28%, rgba(3,9,20,0.20) 55%, transparent 78%)',
        blendMode: 'multiply',
        blur: 32,
        opacity: 0.9,
      },
      {
        background:
          'radial-gradient(ellipse 50% 28% at 72% 18%, rgba(89,62,151,0.10) 0%, rgba(57,44,100,0.04) 45%, transparent 82%)',
        blendMode: 'screen',
        blur: 55,
        opacity: 0.7,
      },
    ],
  },
  {
    id: 'aurora-beams',
    name: 'Aurora Beams',
    dark: true,
    text: '#ffffff',
    grain: true,
    layers: [
      {
        background: 'radial-gradient(55.8% 55.49% at 50% 100%, rgb(38, 77, 76) 0%, rgba(25, 48, 47, 0) 100%)',
        blendMode: 'screen',
        blur: 0,
        opacity: 1,
      },
      {
        background:
          '\n        repeating-linear-gradient(\n          100deg,\n          #262626 0%,\n          #262626 3%,\n          rgba(38, 38, 38, 0.7) 5%,\n          rgba(38, 38, 38, 0.7) 7%,\n          transparent 10%,\n          transparent 12%,\n          rgba(38, 38, 38, 0.7) 14%,\n          #262626 16%\n        ),\n        repeating-linear-gradient(\n          100deg,\n          #9ca3af 0%,\n          #9ca3af 1.5%,\n          rgba(156, 163, 175, 0.8) 2%,\n          #6b7280 3%,\n          #6b7280 4%,\n          rgba(156, 163, 175, 0.8) 4.5%,\n          #9ca3af 5%\n        )\n      ',
        blendMode: 'screen',
        blur: 30,
        opacity: 0.9,
        backgroundSize: '300% 200%',
      },
      {
        background: 'radial-gradient(ellipse at 100% 100%, #ffffff 20%, #0a0a0a 80%)',
        blendMode: 'multiply',
        blur: 0,
        opacity: 1,
      },
    ],
  },
  {
    id: 'phantom-arc',
    name: 'Phantom Arc',
    dark: true,
    text: '#e0e8ff',
    grain: false,
    layers: [
      {
        background:
          'radial-gradient(ellipse 120% 145% at 50% -50%, rgba(0,0,0,0) 60%, rgb(12,24,210) 78%, rgba(0,0,0,0) 85%)',
        blendMode: 'screen',
        blur: 20,
        opacity: 1,
      },
      {
        background:
          'radial-gradient(ellipse 120% 145% at 50% -50%, rgba(0,0,0,0) 55%, rgba(12,24,210,0.4) 80%, rgba(0,0,0,0) 100%)',
        blendMode: 'screen',
        blur: 70,
        opacity: 0.9,
      },
      {
        background:
          'radial-gradient(ellipse 120% 145% at 50% -50%, rgba(0,0,0,0) 83.5%, #c8a8a6 84.5%, rgba(0,0,0,0) 85.5%)',
        blendMode: 'lighten',
        blur: 20,
        opacity: 0.8,
      },
    ],
  },
  {
    id: 'vercel-edge-glow',
    name: 'Vercel Edge',
    dark: true,
    text: '#ffffff',
    grain: false,
    layers: [
      {
        background:
          'radial-gradient(ellipse 120% 145% at 50% -50%, rgba(0,0,0,0) 58%, rgb(240,240,245) 76%, rgba(0,0,0,0) 84%)',
        blendMode: 'screen',
        blur: 25,
        opacity: 0.9,
      },
      {
        background:
          'radial-gradient(ellipse 120% 145% at 50% -50%, rgba(0,0,0,0) 50%, rgba(121,42,242,0.35) 78%, rgba(0,0,0,0) 100%)',
        blendMode: 'screen',
        blur: 80,
        opacity: 1,
      },
      {
        background:
          'radial-gradient(ellipse 120% 145% at 50% -50%, rgba(0,0,0,0) 82.5%, #ff007a 83.5%, rgba(0,0,0,0) 84.5%)',
        blendMode: 'lighten',
        blur: 12,
        opacity: 0.75,
      },
    ],
  },
  {
    id: 'blood-aurora',
    name: 'Blood Aurora',
    dark: true,
    text: '#ffe0d0',
    grain: true,
    layers: [
      {
        background:
          'linear-gradient(154deg, transparent 18%, rgba(60,10,10,0.06) 29%, rgba(255,40,0,0.40) 36%, rgb(255,255,255) 42%, rgba(207,60,20,0.32) 48%, rgba(158,20,10,0.22) 55%, rgba(255,90,0,0.30) 62%, rgba(60,15,10,0.08) 68%, transparent 82%)',
        blendMode: 'screen',
        blur: 34,
        opacity: 1,
      },
      {
        background:
          'linear-gradient(128deg, transparent 28%, rgba(80,10,20,0.06) 38%, rgba(255,80,0,0.35) 43%, rgb(255,255,255) 48%, rgba(200,60,30,0.22) 52%, rgba(255,40,0,0.25) 57%, rgba(90,20,10,0.10) 62%, transparent 76%)',
        blendMode: 'screen',
        blur: 30,
        opacity: 0.9,
      },
      {
        background:
          'radial-gradient(ellipse 78% 20% at 51% 53%, rgba(200,50,20,0.24) 0%, rgba(100,20,10,0.10) 45%, transparent 82%)',
        blendMode: 'screen',
        blur: 28,
        opacity: 0.9,
      },
      {
        background:
          'radial-gradient(ellipse 48% 9% at 52% 50%, rgba(255,220,190,0.14) 0%, rgba(200,80,50,0.06) 45%, transparent 80%)',
        blendMode: 'screen',
        blur: 70,
        opacity: 1,
      },
      {
        background:
          'linear-gradient(to top, rgba(5,1,1,0.90) 0%, rgba(5,1,1,0.58) 28%, rgba(5,1,1,0.20) 55%, transparent 78%)',
        blendMode: 'multiply',
        blur: 32,
        opacity: 0.9,
      },
      {
        background:
          'radial-gradient(ellipse 50% 28% at 72% 18%, rgba(150,90,20,0.10) 0%, rgba(100,60,10,0.04) 45%, transparent 82%)',
        blendMode: 'screen',
        blur: 55,
        opacity: 0.7,
      },
    ],
  },
  {
    id: 'prism-spectral-edge',
    name: 'Spectral Edge',
    dark: true,
    text: '#f0f9ff',
    grain: false,
    layers: [
      {
        background:
          'linear-gradient(90deg, transparent 0%, rgba(59,130,246,0.04) 32%, rgba(6,182,212,0.18) 45%, rgba(34,197,94,0.22) 51%, rgba(250,204,21,0.20) 57%, rgba(244,63,94,0.18) 64%, transparent 82%)',
        blendMode: 'screen',
        blur: 30,
        opacity: 1,
      },
      {
        background:
          'linear-gradient(102deg, transparent 38%, rgba(255,255,255,0.22) 46%, rgba(125,211,252,0.14) 51%, transparent 60%)',
        blendMode: 'screen',
        blur: 16,
        opacity: 0.85,
      },
      {
        background: 'radial-gradient(ellipse 25% 65% at 92% 50%, rgba(139,92,246,0.16) 0%, transparent 78%)',
        blendMode: 'screen',
        blur: 35,
        opacity: 0.8,
      },
    ],
  },
  {
    id: 'deep-lagoon',
    name: 'Deep Lagoon',
    dark: true,
    text: '#d9f4ec',
    grain: false,
    layers: [
      {
        background:
          'linear-gradient(rgba(0,0,0,0) 0%, rgba(47,209,166,0.12) 28%, rgb(255,255,255) 18%, rgb(61,124,255) 68%, rgb(122,92,255) 100%)',
        blendMode: 'hard-light',
        blur: 36,
      },
      {
        background:
          'linear-gradient(rgba(0,0,0,0) 0%, rgba(47,209,166,0.22) 34%, rgb(255,255,255) 66%, rgb(61,124,255) 82%, rgb(122,92,255) 100%)',
        blendMode: 'soft-light',
        blur: 36,
      },
    ],
  },
  {
    id: 'eclipse-flare',
    name: 'Eclipse Flare',
    dark: true,
    text: '#ffe4f0',
    grain: false,
    layers: [
      {
        background:
          'radial-gradient(ellipse 89% 99% at 50% -38%, rgba(0,0,0,0) 0%, rgb(30,32,35) 38%, rgb(45,70,115) 70%, rgb(142,123,227) 90%, rgb(248,104,196) 100%)',
        blendMode: 'hard-light',
        blur: 50,
        opacity: 0.5,
      },
      {
        background:
          'radial-gradient(ellipse 95% 105% at 50% -34%, rgba(0,0,0,0.15) 0%, rgb(30,32,35) 42%, rgb(55,82,135) 74%, rgb(150,126,228) 92%, rgb(246,108,198) 100%)',
        blendMode: 'soft-light',
        blur: 100,
      },
    ],
  },
  {
    id: 'arctic-dawn',
    name: 'Arctic Dawn',
    dark: true,
    text: '#e8f4ff',
    grain: false,
    layers: [
      {
        background:
          'linear-gradient(rgba(0,0,0,0) 0%, rgba(56,189,248,0.9) 40%, rgb(255,255,255) 70%, rgb(199,210,254) 82%, rgb(249,168,212) 100%)',
        blendMode: 'hard-light',
        blur: 15,
        opacity: 0.55,
      },
      {
        background:
          'linear-gradient(rgba(0,0,0,0) 0%, rgba(56,189,248,0.9) 40%, rgb(255,255,255) 70%, rgb(199,210,254) 82%, rgb(249,168,212) 100%)',
        blendMode: 'soft-light',
        blur: 66,
        opacity: 0.85,
      },
    ],
  },
  {
    id: 'mesh-ember-dusk',
    name: 'Ember Dusk',
    dark: true,
    text: '#fdba74',
    grain: false,
    layers: [
      {
        background: 'radial-gradient(circle at 30% 35%, rgba(234,88,12,0.6) 0%, transparent 45%)',
        blendMode: 'screen',
        blur: 45,
      },
      {
        background: 'radial-gradient(circle at 70% 30%, rgba(251,146,60,0.5) 0%, transparent 40%)',
        blendMode: 'screen',
        blur: 50,
      },
      {
        background: 'radial-gradient(circle at 50% 75%, rgba(153,27,27,0.4) 0%, transparent 50%)',
        blendMode: 'multiply',
        blur: 90,
      },
      {
        background: 'radial-gradient(circle at 20% 80%, rgba(251,191,36,0.2) 0%, transparent 35%)',
        blendMode: 'overlay',
        blur: 55,
      },
    ],
  },
  {
    id: 'nebula-cosmic-dust',
    name: 'Cosmic Dust',
    dark: true,
    text: '#e0d4ff',
    grain: false,
    layers: [
      {
        background: 'radial-gradient(ellipse 40% 50% at 25% 35%, rgba(139,92,246,0.9) 0%, transparent 70%)',
        blendMode: 'screen',
        blur: 50,
      },
      {
        background: 'radial-gradient(ellipse 35% 45% at 70% 60%, rgba(6,182,212,0.8) 0%, transparent 70%)',
        blendMode: 'screen',
        blur: 55,
      },
      {
        background: 'radial-gradient(ellipse 25% 30% at 50% 20%, rgba(244,114,182,0.5) 0%, transparent 70%)',
        blendMode: 'screen',
        blur: 40,
      },
      {
        background: 'radial-gradient(ellipse 20% 25% at 80% 30%, rgba(232,121,249,0.4) 0%, transparent 70%)',
        blendMode: 'screen',
        blur: 35,
      },
    ],
  },
  {
    id: 'void-serpent',
    name: 'Void Serpent',
    dark: true,
    text: '#d8ffe0',
    grain: true,
    layers: [
      {
        background:
          'linear-gradient(154deg, transparent 18%, rgba(10,60,20,0.06) 29%, rgba(140,255,20,0.40) 36%, rgb(255,255,255) 42%, rgba(110,60,200,0.32) 48%, rgba(60,150,40,0.22) 55%, rgba(160,0,255,0.30) 62%, rgba(10,50,20,0.08) 68%, transparent 82%)',
        blendMode: 'screen',
        blur: 34,
        opacity: 1,
      },
      {
        background:
          'linear-gradient(128deg, transparent 28%, rgba(15,80,30,0.06) 38%, rgba(120,0,255,0.35) 43%, rgb(255,255,255) 48%, rgba(70,200,90,0.22) 52%, rgba(150,255,20,0.25) 57%, rgba(20,90,40,0.10) 62%, transparent 76%)',
        blendMode: 'screen',
        blur: 30,
        opacity: 0.9,
      },
      {
        background:
          'radial-gradient(ellipse 78% 20% at 51% 53%, rgba(90,200,60,0.24) 0%, rgba(40,100,30,0.10) 45%, transparent 82%)',
        blendMode: 'screen',
        blur: 28,
        opacity: 0.9,
      },
      {
        background:
          'radial-gradient(ellipse 48% 9% at 52% 50%, rgba(220,255,220,0.14) 0%, rgba(120,80,180,0.06) 45%, transparent 80%)',
        blendMode: 'screen',
        blur: 70,
        opacity: 1,
      },
      {
        background:
          'linear-gradient(to top, rgba(2,5,2,0.90) 0%, rgba(2,5,2,0.58) 28%, rgba(2,5,2,0.20) 55%, transparent 78%)',
        blendMode: 'multiply',
        blur: 32,
        opacity: 0.9,
      },
      {
        background:
          'radial-gradient(ellipse 50% 28% at 72% 18%, rgba(100,30,180,0.10) 0%, rgba(60,20,120,0.04) 45%, transparent 82%)',
        blendMode: 'screen',
        blur: 55,
        opacity: 0.7,
      },
    ],
  },
  {
    id: 'nebula-plasma',
    name: 'Plasma Storm',
    dark: true,
    text: '#e8d5ff',
    grain: false,
    layers: [
      {
        background: 'radial-gradient(ellipse 50% 40% at 35% 50%, rgba(124,58,237,0.9) 0%, transparent 65%)',
        blendMode: 'screen',
        blur: 55,
      },
      {
        background: 'radial-gradient(ellipse 40% 50% at 65% 40%, rgba(59,130,246,0.8) 0%, transparent 60%)',
        blendMode: 'screen',
        blur: 60,
      },
      {
        background: 'radial-gradient(ellipse 30% 35% at 50% 75%, rgba(168,85,247,0.6) 0%, transparent 55%)',
        blendMode: 'screen',
        blur: 45,
      },
      {
        background: 'radial-gradient(ellipse 20% 20% at 20% 25%, rgba(96,165,250,0.4) 0%, transparent 50%)',
        blendMode: 'screen',
        blur: 35,
      },
      {
        background: 'radial-gradient(ellipse 15% 18% at 80% 70%, rgba(147,51,234,0.5) 0%, transparent 60%)',
        blendMode: 'screen',
        blur: 30,
      },
    ],
  },
  {
    id: 'vercel-core',
    name: 'Vercel Core',
    dark: true,
    text: '#ffffff',
    grain: true,
    layers: [
      {
        background:
          'linear-gradient(145deg, transparent 25%, rgba(255,255,255,0.04) 35%, rgba(240,240,245,0.18) 45%, rgba(121,42,242,0.1) 55%, transparent 65%)',
        blendMode: 'screen',
        blur: 20,
        opacity: 1,
      },
      {
        background:
          'radial-gradient(ellipse 85% 25% at 50% 48%, rgba(121,42,242,0.22) 0%, rgba(26,19,92,0.08) 50%, transparent 85%)',
        blendMode: 'screen',
        blur: 35,
        opacity: 0.9,
      },
      {
        background:
          'linear-gradient(145deg, transparent 44.5%, rgba(255,255,255,0.4) 45%, transparent 45.5%)',
        blendMode: 'lighten',
        blur: 8,
        opacity: 0.7,
      },
    ],
  },
  {
    id: 'galactic-bloom',
    name: 'Galactic Bloom',
    dark: true,
    text: '#d4fff2',
    grain: false,
    layers: [
      {
        background: 'radial-gradient(ellipse 50% 45% at 30% 40%, rgba(20,184,166,0.7) 0%, transparent 65%)',
        blendMode: 'screen',
        blur: 60,
      },
      {
        background: 'radial-gradient(ellipse 45% 50% at 68% 55%, rgba(232,121,249,0.6) 0%, transparent 60%)',
        blendMode: 'screen',
        blur: 65,
      },
      {
        background: 'radial-gradient(ellipse 30% 35% at 50% 20%, rgba(99,102,241,0.4) 0%, transparent 55%)',
        blendMode: 'screen',
        blur: 50,
      },
      {
        background:
          '\n          radial-gradient(circle at 14% 22%, rgba(255,255,255,0.8) 1px, transparent 3px),\n          radial-gradient(circle at 76% 30%, rgba(209,250,229,0.9) 1.5px, transparent 4px),\n          radial-gradient(circle at 85% 75%, rgba(255,255,255,0.7) 1px, transparent 3px),\n          radial-gradient(circle at 25% 78%, rgba(250,232,255,1) 1.5px, transparent 4px)\n        ',
        blendMode: 'screen',
        blur: 0,
        opacity: 1,
      },
    ],
  },
  {
    id: 'nebula-arctic-ice',
    name: 'Arctic Ice',
    dark: true,
    text: '#cffafe',
    grain: false,
    layers: [
      {
        background: 'radial-gradient(ellipse 40% 45% at 25% 35%, rgba(34,211,238,0.8) 0%, transparent 65%)',
        blendMode: 'screen',
        blur: 55,
      },
      {
        background: 'radial-gradient(ellipse 35% 40% at 65% 55%, rgba(6,182,212,0.6) 0%, transparent 60%)',
        blendMode: 'screen',
        blur: 50,
      },
      {
        background: 'radial-gradient(ellipse 25% 30% at 75% 25%, rgba(165,243,252,0.4) 0%, transparent 55%)',
        blendMode: 'screen',
        blur: 40,
      },
      {
        background: 'radial-gradient(ellipse 20% 22% at 45% 80%, rgba(103,232,249,0.3) 0%, transparent 50%)',
        blendMode: 'screen',
        blur: 35,
      },
    ],
  },
  {
    id: 'nebula-witch-brew',
    name: "Witch's Brew",
    dark: true,
    text: '#bef264',
    grain: false,
    layers: [
      {
        background: 'radial-gradient(ellipse 42% 48% at 35% 40%, rgba(132,204,22,0.85) 0%, transparent 65%)',
        blendMode: 'screen',
        blur: 55,
      },
      {
        background: 'radial-gradient(ellipse 38% 42% at 70% 50%, rgba(101,163,13,0.7) 0%, transparent 60%)',
        blendMode: 'screen',
        blur: 50,
      },
      {
        background: 'radial-gradient(ellipse 28% 32% at 55% 75%, rgba(163,230,53,0.5) 0%, transparent 55%)',
        blendMode: 'screen',
        blur: 45,
      },
      {
        background: 'radial-gradient(ellipse 18% 20% at 20% 25%, rgba(190,242,100,0.35) 0%, transparent 50%)',
        blendMode: 'screen',
        blur: 30,
      },
    ],
  },
  {
    id: 'nebula-cobalt-dream',
    name: 'Cobalt Dream',
    dark: true,
    text: '#bfdbfe',
    grain: false,
    layers: [
      {
        background: 'radial-gradient(ellipse 42% 48% at 30% 40%, rgba(37,99,235,0.85) 0%, transparent 65%)',
        blendMode: 'screen',
        blur: 55,
      },
      {
        background: 'radial-gradient(ellipse 38% 42% at 70% 50%, rgba(29,78,216,0.7) 0%, transparent 60%)',
        blendMode: 'screen',
        blur: 50,
      },
      {
        background: 'radial-gradient(ellipse 28% 32% at 55% 75%, rgba(59,130,246,0.5) 0%, transparent 55%)',
        blendMode: 'screen',
        blur: 45,
      },
      {
        background: 'radial-gradient(ellipse 18% 20% at 20% 25%, rgba(96,165,250,0.3) 0%, transparent 50%)',
        blendMode: 'screen',
        blur: 35,
      },
    ],
  },
  {
    id: 'nebula-sunset-orchid',
    name: 'Sunset Orchid',
    dark: true,
    text: '#fce7f3',
    grain: false,
    layers: [
      {
        background: 'radial-gradient(ellipse 45% 50% at 35% 40%, rgba(168,85,247,0.85) 0%, transparent 65%)',
        blendMode: 'screen',
        blur: 55,
      },
      {
        background: 'radial-gradient(ellipse 35% 40% at 70% 35%, rgba(251,146,60,0.7) 0%, transparent 60%)',
        blendMode: 'screen',
        blur: 50,
      },
      {
        background: 'radial-gradient(ellipse 30% 35% at 50% 75%, rgba(192,132,252,0.5) 0%, transparent 55%)',
        blendMode: 'screen',
        blur: 45,
      },
      {
        background: 'radial-gradient(ellipse 20% 25% at 80% 70%, rgba(234,179,8,0.35) 0%, transparent 60%)',
        blendMode: 'screen',
        blur: 35,
      },
    ],
  },
  {
    id: 'prism-refract',
    name: 'Refract',
    dark: true,
    text: '#e0f2fe',
    grain: false,
    layers: [
      {
        background:
          'linear-gradient(135deg, transparent 25%, #22d3ee 34%, #3b82f6 40%, #8b5cf6 46%, #ec4899 52%, #f59e0b 58%, #22c55e 64%, transparent 74%)',
        blendMode: 'screen',
        blur: 42,
        opacity: 0.68,
      },
      {
        background:
          'linear-gradient(135deg, transparent 34%, rgba(255,255,255,0.26) 47%, rgba(255,255,255,0.05) 53%, transparent 67%)',
        blendMode: 'screen',
        blur: 14,
        opacity: 0.9,
      },
      {
        background: 'linear-gradient(135deg, transparent 30%, rgba(255,255,255,0.10) 50%, transparent 70%)',
        blendMode: 'overlay',
        blur: 55,
        opacity: 0.8,
      },
    ],
  },
  {
    id: 'prism-polaris',
    name: 'Polaris',
    dark: true,
    text: '#dffaff',
    grain: false,
    layers: [
      {
        background:
          'conic-gradient(from 160deg at 50% 50%, #06b6d4, #2563eb, #7c3aed, #a855f7, #22d3ee, #06b6d4)',
        blendMode: 'screen',
        blur: 62,
        opacity: 0.68,
      },
      {
        background:
          'radial-gradient(circle at 50% 50%, rgba(207,250,254,0.18) 0%, rgba(103,232,249,0.08) 22%, transparent 54%)',
        blendMode: 'screen',
        blur: 25,
        opacity: 0.9,
      },
      {
        background:
          'radial-gradient(circle at 50% 50%, rgba(0,0,0,0.82) 0%, rgba(0,0,0,0.42) 38%, transparent 62%)',
        blendMode: 'multiply',
        blur: 18,
        opacity: 0.9,
      },
    ],
  },
  {
    id: 'prism-aurora-glass',
    name: 'Aurora Glass',
    dark: true,
    text: '#e2fff8',
    grain: false,
    layers: [
      {
        background:
          'conic-gradient(from 210deg at 50% 50%, #10b981, #06b6d4, #67e8f9, #8b5cf6, #22c55e, #10b981)',
        blendMode: 'screen',
        blur: 58,
        opacity: 0.55,
      },
      {
        background:
          'linear-gradient(142deg, transparent 28%, rgba(255,255,255,0.10) 42%, rgba(103,232,249,0.16) 50%, rgba(52,211,153,0.12) 58%, transparent 74%)',
        blendMode: 'screen',
        blur: 24,
        opacity: 0.9,
      },
      {
        background: 'radial-gradient(circle at 50% 50%, rgba(220,255,250,0.12) 0%, transparent 48%)',
        blendMode: 'screen',
        blur: 30,
        opacity: 0.9,
      },
    ],
  },
  {
    id: 'prism-dark-spectrum',
    name: 'Dark Spectrum',
    dark: true,
    text: '#e8d5ff',
    grain: false,
    layers: [
      {
        background:
          'conic-gradient(from 220deg at 50% 55%, #6366f1, #06b6d4, #10b981, #f59e0b, #ef4444, #ec4899, #8b5cf6, #6366f1)',
        blendMode: 'screen',
        blur: 70,
      },
      {
        background: 'radial-gradient(circle at 50% 50%, rgba(0,0,0,0.6) 0%, transparent 50%)',
        blendMode: 'multiply',
        blur: 20,
      },
    ],
  },
  {
    id: 'prism-borealis-shard',
    name: 'Borealis Shard',
    dark: true,
    text: '#d5f5ff',
    grain: false,
    layers: [
      {
        background: 'conic-gradient(from 210deg at 50% 55%, #14b8a6, #6366f1, #ec4899, #22d3ee, #14b8a6)',
        blendMode: 'screen',
        blur: 65,
      },
      {
        background: 'radial-gradient(circle at 50% 50%, rgba(0,0,0,0.55) 0%, transparent 50%)',
        blendMode: 'multiply',
        blur: 20,
      },
    ],
  },
  {
    id: 'grain-copper-patina',
    name: 'Copper Patina',
    dark: true,
    text: '#d5f5ef',
    grain: true,
    layers: [
      {
        background: 'linear-gradient(135deg, #431407 0%, #9a3412 32%, #0f766e 68%, #115e59 100%)',
        blendMode: 'normal',
        blur: 0,
      },
      {
        background:
          'radial-gradient(ellipse 50% 45% at 68% 42%, rgba(94,234,212,0.20) 0%, rgba(20,184,166,0.08) 50%, transparent 76%)',
        blendMode: 'screen',
        blur: 48,
      },
    ],
  },
  {
    id: 'glass-prism-window',
    name: 'Prism Window',
    dark: true,
    text: '#f5f3ff',
    grain: false,
    layers: [
      {
        background: 'linear-gradient(135deg, rgba(30,41,59,0.85) 0%, rgba(51,65,85,0.55) 100%)',
        blendMode: 'normal',
        blur: 0,
      },
      {
        background:
          'linear-gradient(115deg, transparent 24%, rgba(34,211,238,0.18) 34%, rgba(59,130,246,0.18) 42%, rgba(139,92,246,0.20) 50%, rgba(236,72,153,0.15) 58%, rgba(245,158,11,0.12) 66%, transparent 78%)',
        blendMode: 'screen',
        blur: 32,
      },
      {
        background: 'linear-gradient(125deg, transparent 40%, rgba(255,255,255,0.22) 49%, transparent 58%)',
        blendMode: 'screen',
        blur: 12,
      },
      {
        background: 'radial-gradient(circle at 68% 32%, rgba(255,255,255,0.12) 0%, transparent 35%)',
        blendMode: 'screen',
        blur: 30,
      },
    ],
  },
  {
    id: 'glass-neon-refraction',
    name: 'Neon Refraction',
    dark: true,
    text: '#f0f9ff',
    grain: false,
    layers: [
      {
        background:
          'linear-gradient(135deg, rgba(15,23,42,0.96) 0%, rgba(30,27,75,0.72) 50%, rgba(76,29,149,0.36) 100%)',
        blendMode: 'normal',
        blur: 0,
      },
      {
        background:
          'linear-gradient(112deg, transparent 20%, rgba(34,211,238,0.20) 34%, rgba(59,130,246,0.18) 43%, rgba(139,92,246,0.24) 52%, rgba(236,72,153,0.18) 62%, transparent 78%)',
        blendMode: 'screen',
        blur: 32,
      },
      {
        background: 'radial-gradient(ellipse 40% 55% at 72% 38%, rgba(217,70,239,0.22) 0%, transparent 72%)',
        blendMode: 'screen',
        blur: 52,
      },
      {
        background: 'linear-gradient(45deg, transparent 32%, rgba(255,255,255,0.12) 48%, transparent 62%)',
        blendMode: 'screen',
        blur: 13,
      },
    ],
  },
  {
    id: 'flux-volcanic-glass',
    name: 'Volcanic Glass',
    dark: true,
    text: '#fed7aa',
    grain: false,
    layers: [
      {
        background:
          'radial-gradient(ellipse 50% 42% at 32% 55%, rgba(234,88,12,0.72) 0%, rgba(124,45,18,0.18) 48%, transparent 72%)',
        blendMode: 'screen',
        blur: 38,
      },
      {
        background:
          'radial-gradient(ellipse 42% 55% at 68% 38%, rgba(245,158,11,0.64) 0%, rgba(180,83,9,0.14) 48%, transparent 72%)',
        blendMode: 'screen',
        blur: 48,
      },
      {
        background: 'radial-gradient(ellipse 24% 28% at 52% 70%, rgba(254,240,138,0.40) 0%, transparent 65%)',
        blendMode: 'screen',
        blur: 30,
      },
    ],
  },
  {
    id: 'chrome-inferno',
    name: 'Chrome Inferno',
    dark: true,
    text: '#ffffff',
    grain: true,
    layers: [
      {
        background: 'radial-gradient(55.8% 55.49% at 50% 100%, rgb(120,30,10) 0%, rgba(80,15,5,0) 100%)',
        blendMode: 'screen',
        blur: 0,
        opacity: 1,
      },
      {
        background:
          '\n          repeating-linear-gradient(\n            100deg,\n            #331100 0%,\n            #331100 3%,\n            rgba(80, 30, 10, 0.7) 5%,\n            rgba(80, 30, 10, 0.7) 7%,\n            transparent 10%,\n            transparent 12%,\n            rgba(80, 30, 10, 0.7) 14%,\n            #331100 16%\n          ),\n          repeating-linear-gradient(\n            100deg,\n            #ff6b00 0%,\n            #ff6b00 1.5%,\n            rgba(255, 107, 0, 0.8) 2%,\n            #b91c1c 3%,\n            #b91c1c 4%,\n            rgba(255, 107, 0, 0.8) 4.5%,\n            #ff6b00 5%\n          )\n        ',
        blendMode: 'screen',
        blur: 30,
        opacity: 0.9,
        backgroundSize: '300% 200%',
      },
      {
        background: 'radial-gradient(ellipse at 100% 100%, #ffffff 20%, #0a0000 80%)',
        blendMode: 'multiply',
        blur: 0,
        opacity: 1,
      },
    ],
  },
]
