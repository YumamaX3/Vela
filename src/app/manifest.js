export default function manifest() {
  return {
    name: 'Vela — AI Gateway',
    short_name: 'Vela',
    description: 'One endpoint for all your AI providers. Manage keys, monitor usage, and scale effortlessly.',
    start_url: '/',
    display: 'standalone',
    background_color: '#0a0a0a',
    theme_color: '#0a0a0a',
    orientation: 'portrait-primary',
    icons: [
      { src: '/vela-mark.png', sizes: '160x160', type: 'image/png' },
    ],
  }
}
