# Client

React SPA for the Cinema Ticket Booking System.

- React 19, Vite
- Tailwind CSS 4, shadcn/ui (`radix-nova` style, configured in `components.json`)
- `@/` alias points to `src/`

## Scripts

```bash
npm run dev       # start the dev server
npm run build     # production build into dist/
npm run preview   # preview the production build
npm run lint      # oxlint
```

## Adding shadcn/ui components

```bash
npx shadcn@latest add <component>
```

Components are generated into `src/components/ui/`.
