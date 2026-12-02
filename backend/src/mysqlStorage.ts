import mysql, { type PoolConnection } from 'mysql2/promise';
import type {
  CartItem,
  ContactMessage,
  Order,
  Product,
  ProductReview,
  User,
} from '../../frontend/src/types';

export interface CuentaAlmacenada {
  user: User;
  passwordHash: string;
  passwordSalt: string;
}

export interface EstadoAplicacion {
  cuentas: CuentaAlmacenada[];
  productos: Product[];
  pedidos: Order[];
  resenas: ProductReview[];
  mensajes: ContactMessage[];
  carritos: Array<[string, CartItem[]]>;
  sesiones: Array<[string, { email: string; expiresAt: number }]>,
  verificaciones: Array<[string, { codeHash: string; expiresAt: number }]>,
  restablecimientos: Array<[string, { codeHash: string; expiresAt: number }]>
}

const puerto = Number(process.env.DB_PORT || 3306);
const baseDatos = process.env.DB_NAME || 'tuki_bikes';

export const conexion = mysql.createPool({
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number.isFinite(puerto) ? puerto : 3306,
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: baseDatos,
  waitForConnections: true,
  connectionLimit: Number(process.env.DB_CONNECTION_LIMIT || 10),
  queueLimit: 0,
  charset: 'utf8mb4',
  dateStrings: true,
});

function objetoJson<T>(valor: unknown, predeterminado: T): T {
  if (typeof valor !== 'string' || !valor.trim()) return predeterminado;
  try {
    return JSON.parse(valor) as T;
  } catch {
    return predeterminado;
  }
}

function fechaMysql(valor: string | undefined | null): string | null {
  if (!valor) return null;
  const fecha = new Date(valor);
  if (Number.isNaN(fecha.getTime())) {
    return /^\d{4}-\d{2}-\d{2}$/.test(valor) ? `${valor} 00:00:00` : null;
  }
  return fecha.toISOString().slice(0, 19).replace('T', ' ');
}

function fechaIso(valor: string | Date | null | undefined): string {
  if (!valor) return new Date().toISOString();
  const texto = valor instanceof Date ? valor.toISOString() : String(valor);
  if (/^\d{4}-\d{2}-\d{2}$/.test(texto)) return `${texto}T00:00:00.000Z`;
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(texto)) return `${texto.replace(' ', 'T')}Z`;
  return texto;
}

function slug(valor: string): string {
  const normalizado = valor.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  return normalizado.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 55) || 'sin_clasificar';
}

function estadoId(estado: string): string {
  return estado || 'pending';
}

function estadoCuenta(valor: unknown): User['accountStatus'] {
  return valor === 'pending' || valor === 'inactive' ? valor : 'active';
}

export async function comprobarConexion(): Promise<void> {
  await conexion.query('SELECT 1 AS conexion_ok');
}

export async function cargarEstado(): Promise<EstadoAplicacion> {
  const [usuarios] = await conexion.query<any[]>(`
    SELECT u.*, r.codigo_rol
    FROM usuario u
    INNER JOIN rol r ON r.id_rol = u.id_rol
    ORDER BY u.fecha_registro DESC
  `);

  const [productosDb] = await conexion.query<any[]>(`
    SELECT p.*, c.nombre_categoria, m.nombre_marca
    FROM producto p
    INNER JOIN categoria c ON c.id_categoria = p.id_categoria
    INNER JOIN marca m ON m.id_marca = p.id_marca
    ORDER BY p.fecha_registro DESC, p.id_producto
  `);

  const [pedidosDb] = await conexion.query<any[]>(`
    SELECT p.*, e.codigo_estado, u.nombre AS nombre_usuario,
           pg.estado_pago AS pago_estado, pg.metodo_pago AS pago_metodo,
           pg.codigo_transaccion AS pago_codigo, pg.fecha_pago
    FROM pedido p
    INNER JOIN estado_pedido e ON e.id_estado = p.id_estado
    INNER JOIN usuario u ON u.id_usuario = p.id_usuario
    LEFT JOIN pago pg ON pg.id_pedido = p.id_pedido
    ORDER BY p.fecha_pedido DESC
  `);

  const [detallesDb] = await conexion.query<any[]>(`
    SELECT id_pedido, id_producto, nombre_producto, cantidad, precio_unitario
    FROM detalle_pedido
    ORDER BY id_pedido
  `);

  const [resenasDb] = await conexion.query<any[]>(`
    SELECT r.*, u.nombre AS nombre_usuario
    FROM resena r
    INNER JOIN usuario u ON u.id_usuario = r.id_usuario
    ORDER BY r.fecha_creacion DESC
  `);

  const [mensajesDb] = await conexion.query<any[]>(`
    SELECT id_mensaje, nombre, correo, mensaje, fecha_creacion
    FROM mensaje_contacto ORDER BY fecha_creacion DESC LIMIT 200
  `);

  const cuentas: CuentaAlmacenada[] = usuarios.map((fila) => ({
    user: {
      id: String(fila.id_usuario),
      name: String(fila.nombre),
      document: String(fila.documento || ''),
      email: String(fila.correo).toLowerCase(),
      role: fila.codigo_rol === 'admin' ? 'admin' : 'customer',
      active: fila.estado_cuenta !== 'inactive',
      accountStatus: estadoCuenta(fila.estado_cuenta),
      createdAt: String(fila.fecha_registro || '').slice(0, 10),
      lastAccessAt: fila.ultimo_acceso ? String(fila.ultimo_acceso).slice(0, 10) : undefined,
      orders: 0,
      totalSpent: 0,
    },
    passwordHash: String(fila.clave_hash || ''),
    passwordSalt: String(fila.sal_contrasena || ''),
  }));

  const productos: Product[] = productosDb.map((fila) => ({
    id: String(fila.id_producto),
    name: String(fila.nombre),
    brand: String(fila.nombre_marca),
    category: String(fila.nombre_categoria),
    price: Number(fila.precio),
    normalPrice: Number(fila.precio),
    originalPrice: fila.precio_anterior == null ? undefined : Number(fila.precio_anterior),
    promoType: fila.tipo_promocion || undefined,
    discountPercent: fila.porcentaje_descuento == null ? undefined : Number(fila.porcentaje_descuento),
    specialPrice: fila.precio_especial == null ? undefined : Number(fila.precio_especial),
    promoStartDate: fila.fecha_inicio_promocion ? String(fila.fecha_inicio_promocion).slice(0, 10) : undefined,
    promoEndDate: fila.fecha_fin_promocion ? String(fila.fecha_fin_promocion).slice(0, 10) : undefined,
    description: String(fila.descripcion || ''),
    material: String(fila.material || ''),
    specs: objetoJson<Record<string, string>>(fila.especificaciones_json, {}),
    imageUrl: String(fila.imagen || ''),
    additionalImageUrls: objetoJson<string[]>(fila.imagenes_adicionales_json, []),
    stock: Number(fila.existencias || 0),
    stockMinimo: Number(fila.stock_minimo || 0),
    active: Boolean(fila.estado_producto),
    sold: Number(fila.vendidos || 0),
    rating: Number(fila.valoracion || 0),
    reviews: Number(fila.cantidad_valoraciones || 0),
    createdAt: fila.fecha_registro ? String(fila.fecha_registro).slice(0, 10) : undefined,
    updatedAt: fila.fecha_actualizacion ? String(fila.fecha_actualizacion).slice(0, 10) : undefined,
  }));

  const detallePorPedido = new Map<string, any[]>();
  for (const detalle of detallesDb) {
    const lista = detallePorPedido.get(String(detalle.id_pedido)) || [];
    lista.push(detalle);
    detallePorPedido.set(String(detalle.id_pedido), lista);
  }

  const pedidos: Order[] = pedidosDb.map((fila) => {
    const detalles = detallePorPedido.get(String(fila.id_pedido)) || [];
    return {
      id: String(fila.numero_pedido || fila.id_pedido),
      userId: String(fila.id_usuario),
      userName: String(fila.nombre_usuario || ''),
      items: detalles.map((d) => ({
        productId: String(d.id_producto),
        name: String(d.nombre_producto || ''),
        quantity: Number(d.cantidad),
        price: Number(d.precio_unitario),
      })),
      subtotal: Number(fila.subtotal || fila.total || 0),
      shippingCost: Number(fila.costo_envio || 0),
      total: Number(fila.total || 0),
      status: fila.codigo_estado,
      date: String(fila.fecha_pedido || '').slice(0, 10),
      createdAt: fechaIso(fila.fecha_pedido),
      paymentMethod: String(fila.pago_metodo || fila.metodo_pago || 'TARJETA'),
      paymentStatus: fila.pago_estado || fila.estado_pago || 'Pendiente',
      transactionCode: fila.pago_codigo || fila.codigo_transaccion || undefined,
      paidAt: fila.fecha_pago ? fechaIso(fila.fecha_pago) : undefined,
      shipping: {
        name: String(fila.nombre_recibe || fila.nombre_usuario || ''),
        email: String(fila.correo_recibe || ''),
        phone: String(fila.telefono_recibe || ''),
        city: String(fila.ciudad || ''),
        neighborhood: String(fila.direccion_barrio || ''),
        address: String(fila.direccion_casa || fila.direccion_detalle || ''),
        notes: String(fila.mensaje_contacto || ''),
      },
    };
  });

  const resenas: ProductReview[] = resenasDb.map((fila) => ({
    id: String(fila.id_resena),
    productId: String(fila.id_producto),
    userId: String(fila.id_usuario),
    userName: String(fila.nombre_usuario || ''),
    rating: Number(fila.calificacion),
    comment: String(fila.comentario || ''),
    media: objetoJson(fila.multimedia_json, []),
    createdAt: String(fila.fecha_creacion || '').slice(0, 10),
  }));

  const mensajes: ContactMessage[] = mensajesDb.map((fila) => ({
    id: String(fila.id_mensaje),
    name: String(fila.nombre),
    email: String(fila.correo),
    message: String(fila.mensaje),
    createdAt: fechaIso(fila.fecha_creacion),
  }));

  const [carritoDb] = await conexion.query<any[]>(`
    SELECT c.id_usuario, c.id_producto, c.cantidad, c.precio_guardado
    FROM carrito c ORDER BY c.id_usuario, c.id_producto
  `);
  const productoPorId = new Map(productos.map((p) => [p.id, p]));
  const carritosMap = new Map<string, CartItem[]>();
  for (const fila of carritoDb) {
    const usuarioId = String(fila.id_usuario);
    const producto = productoPorId.get(String(fila.id_producto));
    if (!producto) continue;
    const items = carritosMap.get(usuarioId) || [];
    items.push({
      product: producto,
      quantity: Number(fila.cantidad),
      savedUnitPrice: Number(fila.precio_guardado || producto.price),
    });
    carritosMap.set(usuarioId, items);
  }

  const [tokensDb] = await conexion.query<any[]>(`
    SELECT t.tipo, t.token_hash, u.correo, t.fecha_expiracion
    FROM token t INNER JOIN usuario u ON u.id_usuario = t.id_usuario
    WHERE t.fecha_uso IS NULL AND t.fecha_expiracion > NOW()
  `);
  const sesiones: Array<[string, { email: string; expiresAt: number }]> = [];
  const verificaciones: Array<[string, { codeHash: string; expiresAt: number }]> = [];
  const restablecimientos: Array<[string, { codeHash: string; expiresAt: number }]> = [];
  for (const fila of tokensDb) {
    const correo = String(fila.correo).toLowerCase();
    const registro = { codeHash: String(fila.token_hash), expiresAt: new Date(fila.fecha_expiracion).getTime() };
    if (fila.tipo === 'sesion') sesiones.push([String(fila.token_hash), { email: correo, expiresAt: registro.expiresAt }]);
    if (fila.tipo === 'verificacion') verificaciones.push([correo, registro]);
    if (fila.tipo === 'restablecimiento') restablecimientos.push([correo, registro]);
  }

  return {
    cuentas,
    productos,
    pedidos,
    resenas,
    mensajes,
    carritos: Array.from(carritosMap.entries()),
    sesiones,
    verificaciones,
    restablecimientos,
  };
}

async function asegurarCatalogos(conn: PoolConnection, productos: Product[]): Promise<void> {
  await conn.execute(`INSERT INTO rol (id_rol,codigo_rol,nombre_rol) VALUES
    ('rol_cliente','customer','Cliente'),('rol_admin','admin','Administrador')
    ON DUPLICATE KEY UPDATE nombre_rol=VALUES(nombre_rol)`);
  await conn.execute(`INSERT INTO estado_pedido (id_estado,codigo_estado,nombre_estado) VALUES
    ('pending','pending','Pendiente'),('confirmed','confirmed','Confirmado'),
    ('shipped','shipped','Enviado'),('delivered','delivered','Entregado'),
    ('cancelled','cancelled','Cancelado')
    ON DUPLICATE KEY UPDATE nombre_estado=VALUES(nombre_estado)`);
  const categorias = new Set(productos.map((p) => String(p.category || 'Sin clasificar')));
  const marcas = new Set(productos.map((p) => String(p.brand || 'Sin marca')));
  for (const nombre of categorias) {
    await conn.execute(
      'INSERT INTO categoria (id_categoria,nombre_categoria) VALUES (?,?) ON DUPLICATE KEY UPDATE nombre_categoria=VALUES(nombre_categoria)',
      [`cat_${slug(nombre)}`, nombre],
    );
  }
  for (const nombre of marcas) {
    await conn.execute(
      'INSERT INTO marca (id_marca,nombre_marca) VALUES (?,?) ON DUPLICATE KEY UPDATE nombre_marca=VALUES(nombre_marca)',
      [`mar_${slug(nombre)}`, nombre],
    );
  }
}

export async function guardarEstado(estado: EstadoAplicacion): Promise<void> {
  const conn = await conexion.getConnection();
  try {
    await conn.beginTransaction();
    await asegurarCatalogos(conn, estado.productos);

    for (const cuenta of estado.cuentas) {
      const u = cuenta.user;
      const idRol = u.role === 'admin' ? 'rol_admin' : 'rol_cliente';
      await conn.execute(
        `INSERT INTO usuario
          (id_usuario,id_rol,nombre,correo,clave_hash,sal_contrasena,iteraciones_contrasena,documento,estado_cuenta,fecha_registro,ultimo_acceso)
         VALUES (?,?,?,?,?,?,?,?,?,?,?)
         ON DUPLICATE KEY UPDATE id_rol=VALUES(id_rol),nombre=VALUES(nombre),correo=VALUES(correo),
           clave_hash=VALUES(clave_hash),sal_contrasena=VALUES(sal_contrasena),
           iteraciones_contrasena=VALUES(iteraciones_contrasena),documento=VALUES(documento),
           estado_cuenta=VALUES(estado_cuenta),ultimo_acceso=VALUES(ultimo_acceso)`,
        [u.id, idRol, u.name, u.email.toLowerCase(), cuenta.passwordHash, cuenta.passwordSalt, 1,
          u.document || null, u.accountStatus, fechaMysql(u.createdAt), fechaMysql(u.lastAccessAt || null)],
      );
    }

    for (const p of estado.productos) {
      const base = Math.round(Number(p.normalPrice ?? p.price) || 0);
      const promo = p.promoType || null;
      await conn.execute(
        `INSERT INTO producto
          (id_producto,id_categoria,id_marca,nombre,descripcion,material,imagen,imagenes_adicionales_json,
           especificaciones_json,precio,precio_anterior,tipo_promocion,porcentaje_descuento,precio_especial,
           fecha_inicio_promocion,fecha_fin_promocion,existencias,stock_minimo,estado_producto,vendidos,
           valoracion,cantidad_valoraciones,fecha_registro,fecha_actualizacion)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
         ON DUPLICATE KEY UPDATE id_categoria=VALUES(id_categoria),id_marca=VALUES(id_marca),
           nombre=VALUES(nombre),descripcion=VALUES(descripcion),material=VALUES(material),imagen=VALUES(imagen),
           imagenes_adicionales_json=VALUES(imagenes_adicionales_json),especificaciones_json=VALUES(especificaciones_json),
           precio=VALUES(precio),precio_anterior=VALUES(precio_anterior),tipo_promocion=VALUES(tipo_promocion),
           porcentaje_descuento=VALUES(porcentaje_descuento),precio_especial=VALUES(precio_especial),
           fecha_inicio_promocion=VALUES(fecha_inicio_promocion),fecha_fin_promocion=VALUES(fecha_fin_promocion),
           existencias=VALUES(existencias),stock_minimo=VALUES(stock_minimo),estado_producto=VALUES(estado_producto),
           vendidos=VALUES(vendidos),valoracion=VALUES(valoracion),cantidad_valoraciones=VALUES(cantidad_valoraciones),
           fecha_actualizacion=VALUES(fecha_actualizacion)`,
        [p.id, `cat_${slug(String(p.category || 'Sin clasificar'))}`, `mar_${slug(String(p.brand || 'Sin marca'))}`,
          p.name, p.description || '', p.material || '', p.imageUrl || '', JSON.stringify(p.additionalImageUrls || []),
          JSON.stringify(p.specs || {}), base, p.originalPrice ?? null, promo, p.discountPercent ?? null,
          p.specialPrice ?? null, p.promoStartDate || null, p.promoEndDate || null, p.stock, p.stockMinimo || 0,
          p.active ? 1 : 0, p.sold || 0, p.rating || 0, p.reviews || 0,
          fechaMysql(p.createdAt || null), fechaMysql(p.updatedAt || null)],
      );
    }

    for (const pedido of estado.pedidos) {
      const envio = pedido.shipping || {};
      await conn.execute(
        `INSERT INTO pedido
          (id_pedido,id_usuario,id_estado,numero_pedido,fecha_pedido,fecha_actualizacion,subtotal,costo_envio,total,
           metodo_pago,estado_pago,codigo_transaccion,nombre_recibe,correo_recibe,telefono_recibe,ciudad,
           direccion_barrio,direccion_detalle,direccion_casa,mensaje_contacto)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
         ON DUPLICATE KEY UPDATE id_usuario=VALUES(id_usuario),id_estado=VALUES(id_estado),
           numero_pedido=VALUES(numero_pedido),fecha_actualizacion=VALUES(fecha_actualizacion),subtotal=VALUES(subtotal),
           costo_envio=VALUES(costo_envio),total=VALUES(total),metodo_pago=VALUES(metodo_pago),
           estado_pago=VALUES(estado_pago),codigo_transaccion=VALUES(codigo_transaccion),
           nombre_recibe=VALUES(nombre_recibe),correo_recibe=VALUES(correo_recibe),telefono_recibe=VALUES(telefono_recibe),
           ciudad=VALUES(ciudad),direccion_barrio=VALUES(direccion_barrio),direccion_detalle=VALUES(direccion_detalle),
           direccion_casa=VALUES(direccion_casa),mensaje_contacto=VALUES(mensaje_contacto)`,
        [pedido.id, pedido.userId, estadoId(pedido.status), pedido.id, fechaMysql(pedido.createdAt || pedido.date),
          fechaMysql(pedido.createdAt || pedido.date), pedido.subtotal ?? pedido.total, pedido.shippingCost ?? 0,
          pedido.total, pedido.paymentMethod || 'TARJETA', pedido.paymentStatus || 'Pendiente',
          pedido.transactionCode || null, envio.name || pedido.userName || '', envio.email || '', envio.phone || '',
          envio.city || '', envio.neighborhood || '', envio.address || '', envio.address || '', envio.notes || ''],
      );
      for (const item of pedido.items) {
        if (!item.productId) continue;
        await conn.execute(
          `INSERT INTO detalle_pedido (id_pedido,id_producto,nombre_producto,cantidad,precio_unitario,subtotal)
           VALUES (?,?,?,?,?,?) ON DUPLICATE KEY UPDATE nombre_producto=VALUES(nombre_producto),
           cantidad=VALUES(cantidad),precio_unitario=VALUES(precio_unitario),subtotal=VALUES(subtotal)`,
          [pedido.id, item.productId, item.name, item.quantity, item.price, item.quantity * item.price],
        );
      }
      await conn.execute(
        `INSERT INTO pago (id_pago,id_pedido,fecha_pago,valor_pago,metodo_pago,estado_pago,codigo_transaccion)
         VALUES (?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE fecha_pago=VALUES(fecha_pago),valor_pago=VALUES(valor_pago),
         metodo_pago=VALUES(metodo_pago),estado_pago=VALUES(estado_pago),codigo_transaccion=VALUES(codigo_transaccion)`,
        [`pago_${pedido.id}`.slice(0, 100), pedido.id, fechaMysql(pedido.paidAt || (pedido.paymentStatus === 'Aprobado' ? pedido.createdAt || pedido.date : null)),
          pedido.total, pedido.paymentMethod || 'TARJETA', pedido.paymentStatus || 'Pendiente', pedido.transactionCode || null],
      );
    }

    for (const resena of estado.resenas) {
      await conn.execute(
        `INSERT INTO resena (id_resena,id_producto,id_usuario,nombre_usuario,calificacion,comentario,multimedia_json,fecha_creacion)
         VALUES (?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE calificacion=VALUES(calificacion),comentario=VALUES(comentario),
         multimedia_json=VALUES(multimedia_json),fecha_creacion=VALUES(fecha_creacion)`,
        [resena.id, resena.productId, resena.userId, resena.userName, resena.rating, resena.comment,
          JSON.stringify(resena.media || []), fechaMysql(resena.createdAt)],
      );
    }

    await conn.query('DELETE FROM carrito');
    for (const [idUsuario, items] of estado.carritos) {
      for (const item of items) {
        await conn.execute(
          `INSERT INTO carrito (id_usuario,id_producto,cantidad,precio_guardado,fecha_actualizacion)
           VALUES (?,?,?,?,NOW())`,
          [idUsuario, item.product.id, item.quantity, item.savedUnitPrice ?? item.product.price],
        );
      }
    }

    for (const mensaje of estado.mensajes) {
      await conn.execute(
        `INSERT INTO mensaje_contacto (id_mensaje,nombre,correo,mensaje,fecha_creacion)
         VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE nombre=VALUES(nombre),correo=VALUES(correo),
         mensaje=VALUES(mensaje)`,
        [mensaje.id, mensaje.name, mensaje.email, mensaje.message, fechaMysql(mensaje.createdAt)],
      );
    }

    await conn.query(`DELETE FROM token WHERE tipo IN ('sesion','verificacion','restablecimiento')`);
    const idUsuarioPorCorreo = new Map(estado.cuentas.map((cuenta) => [cuenta.user.email.toLowerCase(), cuenta.user.id]));
    for (const [hash, sesion] of estado.sesiones) {
      if (sesion.expiresAt <= Date.now()) continue;
      const idUsuario = idUsuarioPorCorreo.get(sesion.email.toLowerCase());
      if (!idUsuario) continue;
      await conn.execute(
        `INSERT INTO token (id_token,id_usuario,tipo,token_hash,fecha_creacion,fecha_expiracion,fecha_uso)
         VALUES (?,?,?,?,NOW(),?,NULL)`,
        [`ses_${hash.slice(0, 56)}`, idUsuario, 'sesion', hash, fechaMysql(new Date(sesion.expiresAt).toISOString())],
      );
    }
    for (const [tipo, registros] of [
      ['verificacion', estado.verificaciones],
      ['restablecimiento', estado.restablecimientos],
    ] as const) {
      for (const [correo, registro] of registros) {
        if (registro.expiresAt <= Date.now()) continue;
        const idUsuario = idUsuarioPorCorreo.get(correo.toLowerCase());
        if (!idUsuario) continue;
        const prefijo = tipo === 'verificacion' ? 'ver_' : 'res_';
        await conn.execute(
          `INSERT INTO token (id_token,id_usuario,tipo,token_hash,fecha_creacion,fecha_expiracion,fecha_uso)
           VALUES (?,?,?,?,NOW(),?,NULL)`,
          [`${prefijo}${idUsuario}`.slice(0, 100), idUsuario, tipo, registro.codeHash,
            fechaMysql(new Date(registro.expiresAt).toISOString())],
        );
      }
    }

    await conn.commit();
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}

export async function cerrarConexion(): Promise<void> {
  await conexion.end();
}
