import { defineConfig } from 'vitepress';

export default defineConfig({
  title: 'NexaCorp Round 2 Co-op Mission',
  description: 'Backend architecture, API reference, security model, and concurrency engineering.',
  themeConfig: {
    search: {
      provider: 'local',
    },
    nav: [
      { text: 'Guide', link: '/getting-started' },
      { text: 'Architecture', link: '/system-design' },
      { text: 'APIs', link: '/apis' },
      { text: 'Security', link: '/security' },
      { text: 'Concurrency', link: '/concurrency' },
    ],
    sidebar: [
      {
        text: 'Introduction',
        items: [
          { text: 'Overview', link: '/' },
          { text: 'Getting Started (5 min)', link: '/getting-started' },
          { text: 'System Design', link: '/system-design' },
        ],
      },
      {
        text: 'Essentials',
        items: [
          { text: 'Back-end Design', link: '/architecture' },
          { text: 'Front-end Contract (Vue 3)', link: '/frontend-design' },
          { text: 'Authentication & RBAC', link: '/authentication' },
          { text: 'Teams & Lobby', link: '/teams-and-lobby' },
          { text: 'Mission Engine', link: '/mission-engine' },
          { text: 'Evidence & Content', link: '/evidence-and-content' },
          { text: 'Realtime & Collaboration', link: '/realtime' },
          { text: 'Admin & Analytics', link: '/admin-and-analytics' },
          { text: 'AI Assistant', link: '/ai-assistant' },
        ],
      },
      {
        text: 'Front-end (Vue 3)',
        items: [
          { text: 'State Model', link: '/frontend-state' },
          { text: 'Page Map & Guards', link: '/frontend-pages' },
          { text: 'Realtime Handling', link: '/frontend-realtime' },
          { text: 'Retry & Jitter Strategy', link: '/frontend-retry' },
          { text: 'Accessibility (a11y)', link: '/frontend-a11y' },
          { text: 'Swapping the Theme', link: '/frontend-theming' },
        ],
      },
      {
        text: 'Deep Dives',
        items: [
          { text: 'Security Architecture', link: '/security' },
          { text: 'Concurrency & Scaling', link: '/concurrency' },
          { text: 'Failure Modes & Recovery', link: '/failure-modes' },
          { text: 'Secrets & Key Rotation', link: '/secrets-runbook' },
          { text: 'Route Security Inventory', link: '/route-inventory' },
        ],
      },
      {
        text: 'Reference',
        items: [
          { text: 'API Reference', link: '/apis' },
          { text: 'Database Schema', link: '/database' },
          { text: 'Deployment', link: '/deployment' },
          { text: 'Glossary', link: '/glossary' },
        ],
      },
    ],
  },
});
