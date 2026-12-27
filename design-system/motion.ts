// NxBaseline — gerado por ds_build.py. Segundos, prontos para GSAP/Motion.
export const dur = {
  "press": 0.08,
  "fast": 0.15,
  "enter": 0.24,
  "draw": 0.5,
  "scene": 0.7,
  "score": 1.6
} as const

export const ease = {
  "out": "power3.out",
  "inout": "power3.inOut",
  "ball": "back.out(1.4)"
} as const   // nomes GSAP

export const easeCss = {
  "out": "cubic-bezier(0.22, 0.8, 0.3, 1)",
  "inout": "cubic-bezier(0.65, 0, 0.35, 1)",
  "ball": "cubic-bezier(0.34, 1.4, 0.64, 1)"
} as const

export const stagger = {
  "item": 0.05,
  "digit": 0.12
} as const

export const scroll = {
  "smooth": "Lenis só na landing",
  "lerp": "0.14"
} as const
