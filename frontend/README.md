# TUKI BIKES — Frontend

React + Vite + Tailwind para Bike Store · TUKI BIKES.

## Requisitos

- Node.js 20+
- Backend ejecutándose en `http://localhost:3000` (ver `backend/README.md`)

## Instalar y ejecutar

```bash
npm install
npm run dev
```

Frontend: `http://localhost:5173` (las llamadas `/api` se envían al backend por el proxy de Vite).

## Responsabilidades

- `assets`: estilos (`index.css`).
- `components`: componentes reutilizables (Navbar, LogoMark, ErrorBoundary, GoogleAuthButton).
- `config`: configuración de Firebase.
- `context`: reservado para el estado global (hoy el estado vive en `App.tsx`).
- `hooks`: hooks propios (`useScrollReveal`).
- `pages`: pantallas (catálogo, carrito, checkout, cuenta, login, `admin/`).
- `services`: reservado para la comunicación con la API (hoy los `fetch` están en `App.tsx`).
- `utils`: validaciones, moneda, promociones, carrito de invitado, búsqueda.

`data.ts`, `types.ts`, `App.tsx` y `main.tsx` quedan en la raíz de `src`.
