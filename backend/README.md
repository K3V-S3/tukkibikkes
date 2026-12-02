# TUKI BIKES — Backend conectado a MySQL

Backend local de TUKI BIKES con Express, TypeScript y MySQL. El servidor usa `server.ts` y persiste usuarios, sesiones, productos, carritos, pedidos, detalles, pagos, reseñas y mensajes en la base de datos `tuki_bikes`.

## 1. Crear la base de datos

1. Abre MySQL Workbench y conéctate a tu servidor local.
2. Abre el archivo `TUKI_BIKES_MYSQL_ES.sql`, que está en la carpeta principal del proyecto.
3. Ejecuta el script completo con el botón del rayo.
4. En el panel **Schemas**, actualiza la lista y comprueba que aparezca `tuki_bikes`.

El modelo central sigue el diagrama relacional `Diagrama_ER_BikeStore.drawio`: `rol`, `usuario`, `token`, `pedido`, `detalle_pedido`, `pago`, `producto`, `categoria` y `marca`. Se agregan tablas auxiliares para las funciones existentes de carrito, reseñas y contacto.

## 2. Configurar la conexión

Dentro de `backend`, copia `.env.example` y nombra la copia `.env`. Modifica estos valores para que coincidan con MySQL Workbench:

```ini
DB_HOST=127.0.0.1
DB_PORT=3306
DB_USER=root
DB_PASSWORD=TU_CONTRASENA_DE_MYSQL
DB_NAME=tuki_bikes
```

No escribas la contraseña de Workbench en el SQL. Va únicamente en `backend/.env`.

## 3. Instalar y arrancar

Abre una terminal dentro de la carpeta `backend` y ejecuta:

```bash
npm install
npm run dev
```

Abre `http://localhost:3000` en el navegador. En el primer inicio, si las tablas están vacías, el backend carga los 13 productos y las cuentas de demostración del proyecto.

## 4. Cuenta administradora de demostración

- Correo: `admints@tukibikes.com`
- Contraseña: `Tuk1B1k3S4DM1n!`

Las cuentas de demostración de cliente usan `BikeStore2026!`.

## 5. Comprobación en Workbench

Después de iniciar el backend, ejecuta consultas como:

```sql
USE tuki_bikes;
SELECT * FROM producto;
SELECT * FROM usuario;
SELECT * FROM pedido;
SELECT * FROM detalle_pedido;
SELECT * FROM pago;
```

Las modificaciones realizadas desde la tienda se guardan en MySQL.

## Notas

- MySQL debe estar iniciado antes de ejecutar `npm run dev`.
- Si aparece `Access denied`, revisa `DB_USER` y `DB_PASSWORD`.
- Si aparece `ECONNREFUSED`, inicia el servicio de MySQL y verifica `DB_HOST` y `DB_PORT`.
- El backend local (`server.ts`) es el que se conecta a MySQL. `src/app.ts` conserva el handler anterior para Cloudflare D1 y no es el punto de entrada usado por `npm run dev`.
