import { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  PieChart,
  Pie,
  Cell,
  AreaChart,
  Area,
} from 'recharts';
import * as XLSX from 'xlsx';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { AppState, AppActions } from '../../App';
import type { OrderStatus } from '../../types';
import { formatCOP } from '../../utils/currency';
import { resolveProductPricing } from '../../utils/promotions';

interface Props {
  state: AppState;
  actions: AppActions;
}

const CATEGORY_OPTIONS = [
  { key: 'all', label: 'Todas las categorías' },
  { key: 'Mountain', label: 'Montaña' },
  { key: 'Road', label: 'Ruta' },
  { key: 'Electric', label: 'Eléctricas' },
  { key: 'Urban', label: 'Urbanas' },
  { key: 'Components', label: 'Componentes' },
  { key: 'Clothing', label: 'Indumentaria' },
  { key: 'Accessories', label: 'Accesorios' },
];

const CATEGORY_LABELS: Record<string, string> = {
  Mountain: 'Montaña',
  Road: 'Ruta',
  Electric: 'Eléctricas',
  Urban: 'Urbanas',
  Components: 'Componentes',
  Clothing: 'Indumentaria',
  Accessories: 'Accesorios',
};

const PIE_COLORS = ['#B7F34A', '#27C7C2', '#38BDF8', '#F59E0B', '#A78BFA', '#F472B6', '#FB7185'];

const STATUS_LABELS: Record<OrderStatus, string> = {
  pending: 'Pendiente',
  confirmed: 'Pagado',
  shipped: 'Enviado',
  delivered: 'Entregado',
  cancelled: 'Cancelado',
};

export default function DashboardView({ state, actions }: Props) {
  const { orders, products } = state;
  const { updateOrderStatus, navigate } = actions;

  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const dateRangeError =
    startDate && endDate && startDate > endDate
      ? 'La fecha inicial no puede ser mayor a la fecha final.'
      : null;

  const productCategoryMap = useMemo(() => {
    const byId = new Map<string, string>();
    const byName = new Map<string, string>();
    products.forEach((p) => {
      byId.set(p.id, p.category);
      byName.set(p.name.toLowerCase(), p.category);
    });
    return { byId, byName };
  }, [products]);

  const getItemCategory = (item: { productId?: string; name: string }): string => {
    if (item.productId && productCategoryMap.byId.has(item.productId)) {
      return productCategoryMap.byId.get(item.productId) || 'Accessories';
    }
    const found = productCategoryMap.byName.get(item.name.toLowerCase());
    if (found) return found;
    return 'Accessories';
  };

  // Filtered orders by date & category
  const filteredOrders = useMemo(() => {
    if (dateRangeError) return [];
    return orders.filter((order) => {
      const orderDate = order.date || order.createdAt?.slice(0, 10) || '';
      if (startDate && orderDate < startDate) return false;
      if (endDate && orderDate > endDate) return false;
      if (categoryFilter !== 'all') {
        return order.items.some((item) => getItemCategory(item) === categoryFilter);
      }
      return true;
    });
  }, [orders, startDate, endDate, categoryFilter, dateRangeError, productCategoryMap]);

  const paidOrders = useMemo(
    () => filteredOrders.filter((o) => o.status !== 'cancelled' && o.status !== 'pending'),
    [filteredOrders],
  );

  // Metrics & charts computed live from filtered paid orders
  const analytics = useMemo(() => {
    let totalRevenue = 0;
    let totalUnits = 0;
    const monthMap = new Map<string, { month: string; revenue: number; orders: number }>();
    const categoryRevenueMap = new Map<string, number>();
    const productRankingMap = new Map<
      string,
      { name: string; category: string; units: number; revenue: number }
    >();

    paidOrders.forEach((order) => {
      const matchingItems =
        categoryFilter === 'all'
          ? order.items
          : order.items.filter((i) => getItemCategory(i) === categoryFilter);

      const orderRevenue = matchingItems.reduce(
        (sum, item) => sum + item.price * item.quantity,
        0,
      );
      const orderUnits = matchingItems.reduce((sum, item) => sum + item.quantity, 0);

      totalRevenue += orderRevenue;
      totalUnits += orderUnits;

      const monthKey = (order.date || '2026-01-01').slice(0, 7);
      const prevMonth = monthMap.get(monthKey) || { month: monthKey, revenue: 0, orders: 0 };
      prevMonth.revenue += orderRevenue;
      prevMonth.orders += 1;
      monthMap.set(monthKey, prevMonth);

      matchingItems.forEach((item) => {
        const cat = getItemCategory(item);
        const lineRev = item.price * item.quantity;
        categoryRevenueMap.set(cat, (categoryRevenueMap.get(cat) || 0) + lineRev);

        const existing = productRankingMap.get(item.name) || {
          name: item.name,
          category: CATEGORY_LABELS[cat] || cat,
          units: 0,
          revenue: 0,
        };
        existing.units += item.quantity;
        existing.revenue += lineRev;
        productRankingMap.set(item.name, existing);
      });
    });

    const monthlyData = Array.from(monthMap.values())
      .sort((a, b) => a.month.localeCompare(b.month))
      .map((m) => ({
        ...m,
        label: m.month,
      }));

    const categoryData = Array.from(categoryRevenueMap.entries())
      .map(([cat, value]) => ({
        name: CATEGORY_LABELS[cat] || cat,
        value,
      }))
      .sort((a, b) => b.value - a.value);

    const topProducts = Array.from(productRankingMap.values())
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 6);

    const avgTicket = paidOrders.length > 0 ? Math.round(totalRevenue / paidOrders.length) : 0;

    return {
      totalRevenue,
      totalUnits,
      paidCount: paidOrders.length,
      avgTicket,
      monthlyData,
      categoryData,
      topProducts,
    };
  }, [paidOrders, categoryFilter, productCategoryMap]);

  const statusBreakdown = useMemo(() => {
    const counts: Record<OrderStatus, number> = {
      pending: 0,
      confirmed: 0,
      shipped: 0,
      delivered: 0,
      cancelled: 0,
    };
    filteredOrders.forEach((o) => {
      counts[o.status] = (counts[o.status] || 0) + 1;
    });
    return counts;
  }, [filteredOrders]);

  // Operational Alerts (CU-21)
  const lowStockProducts = useMemo(
    () =>
      products
        .filter((p) => p.active && p.stock <= p.stockMinimo)
        .sort((a, b) => a.stock - b.stock),
    [products],
  );
  const pendingOrders = useMemo(
    () => orders.filter((o) => o.status === 'pending'),
    [orders],
  );

  const clearFilters = () => {
    setStartDate('');
    setEndDate('');
    setCategoryFilter('all');
    setExportNotice(null);
  };

  // Real Excel Export (CU-26, HU10, HU17)
  const handleExportExcel = () => {
    setExportNotice(null);
    if (dateRangeError) {
      setExportNotice(dateRangeError);
      return;
    }
    if (paidOrders.length === 0) {
      setExportNotice('No hay información disponible para exportar');
      return;
    }

    const detailRows = paidOrders.map((o) => {
      const matchingItems =
        categoryFilter === 'all'
          ? o.items
          : o.items.filter((i) => getItemCategory(i) === categoryFilter);
      const amount = matchingItems.reduce((sum, i) => sum + i.price * i.quantity, 0);
      return {
        Pedido: o.id,
        Fecha: o.date,
        Cliente: o.userName || o.shipping?.name || o.userId,
        MetodoPago: o.paymentMethod,
        Estado: STATUS_LABELS[o.status],
        Productos: matchingItems.map((i) => `${i.name} (x${i.quantity})`).join('; '),
        TotalCOP: amount,
      };
    });

    const summaryRows = [
      { Indicador: 'Periodo desde', Valor: startDate || 'Inicio histórico' },
      { Indicador: 'Periodo hasta', Valor: endDate || 'Actualidad' },
      {
        Indicador: 'Categoría',
        Valor: CATEGORY_OPTIONS.find((c) => c.key === categoryFilter)?.label || categoryFilter,
      },
      { Indicador: 'Ingresos totales (COP)', Valor: analytics.totalRevenue },
      { Indicador: 'Pedidos pagados', Valor: analytics.paidCount },
      { Indicador: 'Unidades vendidas', Valor: analytics.totalUnits },
      { Indicador: 'Ticket promedio (COP)', Valor: analytics.avgTicket },
    ];

    const wb = XLSX.utils.book_new();
    const wsDetail = XLSX.utils.json_to_sheet(detailRows);
    const wsSummary = XLSX.utils.json_to_sheet(summaryRows);
    XLSX.utils.book_append_sheet(wb, wsSummary, 'Resumen');
    XLSX.utils.book_append_sheet(wb, wsDetail, 'Detalle Ventas');
    XLSX.writeFile(wb, `BikeStore_Reporte_Ventas_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  // Real PDF Export (CU-26, HU10, HU17)
  const handleExportPDF = () => {
    setExportNotice(null);
    if (dateRangeError) {
      setExportNotice(dateRangeError);
      return;
    }
    if (paidOrders.length === 0) {
      setExportNotice('No hay información disponible para exportar');
      return;
    }

    const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
    doc.setFontSize(16);
    doc.text('Bike Store · TUKI BIKES — Reporte de Ventas', 40, 44);
    doc.setFontSize(10);
    doc.setTextColor(90);
    doc.text(
      `Periodo: ${startDate || 'Inicio'} a ${endDate || 'Hoy'}   |   Categoría: ${
        CATEGORY_OPTIONS.find((c) => c.key === categoryFilter)?.label || 'Todas'
      }`,
      40,
      64,
    );
    doc.text(
      `Ingresos: ${formatCOP(analytics.totalRevenue)}   |   Pedidos: ${analytics.paidCount}   |   Unidades: ${analytics.totalUnits}   |   Ticket Promedio: ${formatCOP(analytics.avgTicket)}`,
      40,
      82,
    );

    const bodyRows = paidOrders.map((o) => {
      const matchingItems =
        categoryFilter === 'all'
          ? o.items
          : o.items.filter((i) => getItemCategory(i) === categoryFilter);
      const amount = matchingItems.reduce((sum, i) => sum + i.price * i.quantity, 0);
      return [
        o.id,
        o.date,
        o.userName || o.shipping?.name || o.userId,
        o.paymentMethod,
        STATUS_LABELS[o.status],
        formatCOP(amount),
      ];
    });

    autoTable(doc, {
      startY: 100,
      head: [['Pedido', 'Fecha', 'Cliente', 'Método', 'Estado', 'Total COP']],
      body: bodyRows,
      styles: { fontSize: 8.5, cellPadding: 5 },
      headStyles: { fillColor: [11, 13, 14], textColor: [183, 243, 74] },
    });

    doc.save(`BikeStore_Reporte_Ventas_${new Date().toISOString().slice(0, 10)}.pdf`);
  };

  const handleStatusChange = async (orderId: string, nextStatus: OrderStatus) => {
    setStatusNotice(null);
    const res = await updateOrderStatus(orderId, nextStatus);
    if (res.ok) {
      setStatusNotice(`Pedido ${orderId} actualizado a ${STATUS_LABELS[nextStatus]}.`);
    } else {
      setStatusNotice(res.error || 'No se pudo actualizar el estado del pedido.');
    }
  };

  return (
    <div className="space-y-8">
      {/* Header + Export Buttons */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-[var(--brand-text)]">
            Gestión de reportes y dashboard
          </p>
          <h1 className="font-['Barlow_Condensed',sans-serif] font-black text-4xl uppercase text-[var(--text-primary)] mt-1">
            Tablero de control e informes
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleExportExcel}
            className="px-4 py-2.5 bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-400 text-xs font-bold rounded-xl transition-colors cursor-pointer"
          >
            Exportar Excel (.xlsx)
          </button>
          <button
            type="button"
            onClick={handleExportPDF}
            className="px-4 py-2.5 bg-[var(--brand-action)] hover:bg-[var(--brand-hover)] text-[#0B0D0E] text-xs font-bold rounded-xl transition-colors cursor-pointer"
          >
            Exportar PDF (.pdf)
          </button>
        </div>
      </div>

      {/* Filters (HU16) */}
      <div className="bg-[var(--bg-panel)] border border-[var(--border-color)] rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
        <div>
          <label className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1">
            Fecha inicial
          </label>
          <input
            type="date"
            value={startDate}
            onChange={(e) => {
              setStartDate(e.target.value);
              setExportNotice(null);
            }}
            className="tabular-nums w-full px-3.5 py-2.5 bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-xl text-sm text-[var(--text-primary)]"
          />
        </div>
        <div>
          <label className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1">
            Fecha final
          </label>
          <input
            type="date"
            value={endDate}
            onChange={(e) => {
              setEndDate(e.target.value);
              setExportNotice(null);
            }}
            className="tabular-nums w-full px-3.5 py-2.5 bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-xl text-sm text-[var(--text-primary)]"
          />
        </div>
        <div>
          <label className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1">
            Categoría
          </label>
          <select
            value={categoryFilter}
            onChange={(e) => {
              setCategoryFilter(e.target.value);
              setExportNotice(null);
            }}
            className="w-full px-3.5 py-2.5 bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-xl text-sm text-[var(--text-primary)]"
          >
            {CATEGORY_OPTIONS.map((opt) => (
              <option key={opt.key} value={opt.key}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
        <button
          type="button"
          onClick={clearFilters}
          className="px-4 py-2.5 border border-[var(--border-color)] hover:bg-[var(--surface-subtle)] text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] rounded-xl cursor-pointer"
        >
          Limpiar filtros
        </button>
      </div>

      {(dateRangeError || exportNotice) && (
        <div className="p-3.5 bg-red-500/10 border border-red-500/30 rounded-xl text-xs text-red-400" role="alert">
          {dateRangeError || exportNotice}
        </div>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[var(--bg-panel)] border border-[var(--border-color)] rounded-2xl p-5">
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Ingresos (pedidos pagados)
          </p>
          <p className="tabular-nums font-['Barlow_Condensed',sans-serif] font-black text-3xl text-[var(--brand-text)] mt-1">
            {formatCOP(analytics.totalRevenue)}
          </p>
        </div>
        <div className="bg-[var(--bg-panel)] border border-[var(--border-color)] rounded-2xl p-5">
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Pedidos completados
          </p>
          <p className="tabular-nums font-['Barlow_Condensed',sans-serif] font-black text-3xl text-[var(--text-primary)] mt-1">
            {analytics.paidCount}
          </p>
        </div>
        <div className="bg-[var(--bg-panel)] border border-[var(--border-color)] rounded-2xl p-5">
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Unidades vendidas
          </p>
          <p className="tabular-nums font-['Barlow_Condensed',sans-serif] font-black text-3xl text-[var(--text-primary)] mt-1">
            {analytics.totalUnits}
          </p>
        </div>
        <div className="bg-[var(--bg-panel)] border border-[var(--border-color)] rounded-2xl p-5">
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Ticket promedio
          </p>
          <p className="tabular-nums font-['Barlow_Condensed',sans-serif] font-black text-3xl text-[var(--text-primary)] mt-1">
            {formatCOP(analytics.avgTicket)}
          </p>
        </div>
      </div>

      {/* Alerts Section (CU-21) */}
      <div className="bg-[var(--bg-panel)] border border-[var(--border-color)] rounded-2xl p-5">
        <div className="flex items-center justify-between gap-3 mb-4">
          <h2 className="font-['Barlow_Condensed',sans-serif] font-bold text-2xl uppercase text-[var(--text-primary)]">
            Alertas operativas
          </h2>
          <span className="tabular-nums text-xs text-[var(--text-muted)]">
            {lowStockProducts.length} stock bajo · {pendingOrders.length} pagos pendientes
          </span>
        </div>

        {lowStockProducts.length === 0 && pendingOrders.length === 0 ? (
          <p className="text-sm text-[var(--text-secondary)]">
            No hay alertas pendientes en este momento.
          </p>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-amber-400">
                Stock igual o menor al mínimo ({lowStockProducts.length})
              </p>
              {lowStockProducts.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)]">Sin alertas de inventario.</p>
              ) : (
                lowStockProducts.slice(0, 5).map((p) => {
                  const resolved = resolveProductPricing(p);
                  return (
                    <div
                      key={p.id}
                      className="flex items-center justify-between gap-2 p-2.5 bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-xl text-xs"
                    >
                      <span className="text-[var(--text-primary)] font-medium truncate">
                        {resolved.name}
                      </span>
                      <div className="flex items-center gap-3 shrink-0">
                        <span className="tabular-nums text-amber-400 font-bold">
                          Stock: {p.stock} (mín. {p.stockMinimo})
                        </span>
                        <button
                          type="button"
                          onClick={() => navigate('admin-products')}
                          className="text-[var(--brand-text)] hover:underline font-semibold cursor-pointer"
                        >
                          Gestionar
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-sky-400">
                Pedidos pendientes de pago ({pendingOrders.length})
              </p>
              {pendingOrders.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)]">Sin pedidos pendientes de pago.</p>
              ) : (
                pendingOrders.slice(0, 5).map((o) => (
                  <div
                    key={o.id}
                    className="flex items-center justify-between gap-2 p-2.5 bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-xl text-xs"
                  >
                    <span className="tabular-nums text-[var(--text-primary)] font-medium">
                      {o.id} · {o.userName || o.shipping?.name || o.userId}
                    </span>
                    <span className="tabular-nums font-bold text-[var(--brand-text)]">
                      {formatCOP(o.total)}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>

      {/* Charts or Empty State */}
      {analytics.paidCount === 0 ? (
        <div className="bg-[var(--bg-panel)] border border-[var(--border-color)] rounded-2xl p-12 text-center">
          <p className="text-[var(--text-primary)] font-semibold mb-1">
            No se encontró información para los filtros seleccionados
          </p>
          <p className="text-sm text-[var(--text-secondary)]">
            Ajusta el rango de fechas o selecciona otra categoría.
          </p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Monthly Bar Chart */}
            <div className="lg:col-span-7 bg-[var(--bg-panel)] border border-[var(--border-color)] rounded-2xl p-5">
              <h2 className="font-['Barlow_Condensed',sans-serif] font-bold text-2xl uppercase text-[var(--text-primary)] mb-4">
                Ventas mensuales (COP)
              </h2>
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={analytics.monthlyData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.08)" />
                    <XAxis dataKey="label" stroke="#A6ADB0" fontSize={12} />
                    <YAxis
                      stroke="#A6ADB0"
                      fontSize={11}
                      tickFormatter={(v) => `${Math.round(Number(v) / 1000000)}M`}
                    />
                    <Tooltip
                      formatter={(val: unknown) => [formatCOP(Number(val) || 0), 'Ingresos']}
                      contentStyle={{
                        backgroundColor: '#171A1C',
                        borderColor: '#2B3032',
                        borderRadius: '12px',
                        color: '#FFFFFF',
                      }}
                    />
                    <Bar dataKey="revenue" fill="#B7F34A" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Category Pie Chart */}
            <div className="lg:col-span-5 bg-[var(--bg-panel)] border border-[var(--border-color)] rounded-2xl p-5">
              <h2 className="font-['Barlow_Condensed',sans-serif] font-bold text-2xl uppercase text-[var(--text-primary)] mb-4">
                Participación por categoría
              </h2>
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={analytics.categoryData}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={45}
                      outerRadius={80}
                      paddingAngle={3}
                    >
                      {analytics.categoryData.map((entry, index) => (
                        <Cell
                          key={entry.name}
                          fill={PIE_COLORS[index % PIE_COLORS.length]}
                        />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(val: unknown) => formatCOP(Number(val) || 0)}
                      contentStyle={{
                        backgroundColor: '#171A1C',
                        borderColor: '#2B3032',
                        borderRadius: '12px',
                        color: '#FFFFFF',
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="grid grid-cols-2 gap-2 mt-2 text-xs">
                {analytics.categoryData.map((cat, idx) => (
                  <div key={cat.name} className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-[var(--text-secondary)] truncate">
                      <span
                        className="w-2.5 h-2.5 rounded-sm shrink-0"
                        style={{ backgroundColor: PIE_COLORS[idx % PIE_COLORS.length] }}
                      />
                      {cat.name}
                    </span>
                    <span className="tabular-nums font-semibold text-[var(--text-primary)]">
                      {formatCOP(cat.value)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Orders Trend + Top Products */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 bg-[var(--bg-panel)] border border-[var(--border-color)] rounded-2xl p-5">
              <h2 className="font-['Barlow_Condensed',sans-serif] font-bold text-2xl uppercase text-[var(--text-primary)] mb-4">
                Volumen de pedidos por mes
              </h2>
              <div className="h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={analytics.monthlyData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.08)" />
                    <XAxis dataKey="label" stroke="#A6ADB0" fontSize={12} />
                    <YAxis stroke="#A6ADB0" fontSize={12} allowDecimals={false} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#171A1C',
                        borderColor: '#2B3032',
                        borderRadius: '12px',
                        color: '#FFFFFF',
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="orders"
                      stroke="#27C7C2"
                      fill="#27C7C2"
                      fillOpacity={0.2}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="lg:col-span-7 bg-[var(--bg-panel)] border border-[var(--border-color)] rounded-2xl p-5 overflow-x-auto">
              <h2 className="font-['Barlow_Condensed',sans-serif] font-bold text-2xl uppercase text-[var(--text-primary)] mb-4">
                Productos más vendidos en el periodo
              </h2>
              <table className="w-full text-sm text-left">
                <thead className="text-xs uppercase tracking-wider text-[var(--text-muted)] border-b border-[var(--border-color)]">
                  <tr>
                    <th className="py-2 pr-3">Producto</th>
                    <th className="py-2 px-3">Categoría</th>
                    <th className="py-2 px-3 text-right">Unidades</th>
                    <th className="py-2 pl-3 text-right">Ingresos</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-color)]">
                  {analytics.topProducts.map((tp) => (
                    <tr key={tp.name}>
                      <td className="py-2.5 pr-3 font-medium text-[var(--text-primary)]">
                        {tp.name}
                      </td>
                      <td className="py-2.5 px-3 text-xs text-[var(--text-secondary)]">
                        {tp.category}
                      </td>
                      <td className="tabular-nums py-2.5 px-3 text-right text-[var(--text-primary)]">
                        {tp.units}
                      </td>
                      <td className="tabular-nums py-2.5 pl-3 text-right font-semibold text-[var(--brand-text)]">
                        {formatCOP(tp.revenue)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* Orders Management Table (Status Breakdown & Logistics) */}
      <div className="bg-[var(--bg-panel)] border border-[var(--border-color)] rounded-2xl p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <h2 className="font-['Barlow_Condensed',sans-serif] font-bold text-2xl uppercase text-[var(--text-primary)]">
            Gestión de pedidos ({filteredOrders.length})
          </h2>
          <div className="tabular-nums flex flex-wrap gap-3 text-xs text-[var(--text-secondary)]">
            <span>Pendientes: {statusBreakdown.pending}</span>
            <span>· Pagados: {statusBreakdown.confirmed}</span>
            <span>· Enviados: {statusBreakdown.shipped}</span>
            <span>· Entregados: {statusBreakdown.delivered}</span>
            <span>· Cancelados: {statusBreakdown.cancelled}</span>
          </div>
        </div>

        {statusNotice && (
          <div className="mb-3 p-2.5 bg-emerald-500/10 border border-emerald-500/30 rounded-xl text-xs text-emerald-400">
            {statusNotice}
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="text-xs uppercase tracking-wider text-[var(--text-muted)] border-b border-[var(--border-color)]">
              <tr>
                <th className="py-2.5 pr-3">Código</th>
                <th className="py-2.5 px-3">Fecha</th>
                <th className="py-2.5 px-3">Cliente</th>
                <th className="py-2.5 px-3">Método</th>
                <th className="py-2.5 px-3 text-right">Total</th>
                <th className="py-2.5 pl-3 text-right">Estado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-color)]">
              {filteredOrders.slice(0, 12).map((order) => (
                <tr key={order.id}>
                  <td className="tabular-nums py-3 pr-3 font-semibold text-[var(--text-primary)]">
                    {order.id}
                  </td>
                  <td className="tabular-nums py-3 px-3 text-xs text-[var(--text-secondary)]">
                    {order.date}
                  </td>
                  <td className="py-3 px-3 text-[var(--text-primary)]">
                    {order.userName || order.shipping?.name || order.userId}
                  </td>
                  <td className="py-3 px-3 text-xs text-[var(--text-secondary)]">
                    {order.paymentMethod}
                  </td>
                  <td className="tabular-nums py-3 px-3 text-right font-semibold text-[var(--text-primary)]">
                    {formatCOP(order.total)}
                  </td>
                  <td className="py-3 pl-3 text-right">
                    <select
                      value={order.status}
                      onChange={(e) =>
                        void handleStatusChange(order.id, e.target.value as OrderStatus)
                      }
                      aria-label={`Estado pedido ${order.id}`}
                      className="px-2.5 py-1.5 bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-lg text-xs text-[var(--text-primary)]"
                    >
                      <option value="pending">Pendiente</option>
                      <option value="confirmed">Pagado</option>
                      <option value="shipped">Enviado</option>
                      <option value="delivered">Entregado</option>
                      <option value="cancelled">Cancelado</option>
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
