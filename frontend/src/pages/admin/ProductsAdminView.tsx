import { useMemo, useState } from 'react';
import type { AppState, AppActions } from '../../App';
import type { Product, PromoType } from '../../types';
import { formatCOP } from '../../utils/currency';
import { isPromotionActive, resolveProductPricing } from '../../utils/promotions';
import { DEFAULT_PRODUCT_IMAGE } from '../../utils/catalogImages';

interface Props {
  state: AppState;
  actions: AppActions;
}

const CATEGORIES = [
  { key: 'Mountain', label: 'Montaña' },
  { key: 'Road', label: 'Ruta' },
  { key: 'Electric', label: 'Eléctricas' },
  { key: 'Urban', label: 'Urbanas' },
  { key: 'Components', label: 'Componentes' },
  { key: 'Clothing', label: 'Indumentaria' },
  { key: 'Accessories', label: 'Accesorios' },
];

const CATEGORY_LABELS: Record<string, string> = Object.fromEntries(
  CATEGORIES.map((c) => [c.key, c.label]),
);

const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);

function toLocalDateInput(offsetDays = 0): string {
  const d = new Date(Date.now() + offsetDays * 24 * 60 * 60 * 1000);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export default function ProductsAdminView({ state, actions }: Props) {
  const { products } = state;
  const { addProduct, updateProduct, toggleProductActive } = actions;

  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('all');
  const [brandFilter, setBrandFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [banner, setBanner] = useState<{ ok: boolean; text: string } | null>(null);

  // Create / Edit Product Modal
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [formName, setFormName] = useState('');
  const [formBrand, setFormBrand] = useState('');
  const [formCategory, setFormCategory] = useState('Mountain');
  const [formPrice, setFormPrice] = useState('');
  const [formStock, setFormStock] = useState('');
  const [formStockMinimo, setFormStockMinimo] = useState('3');
  const [formMaterial, setFormMaterial] = useState('');
  const [formDescription, setFormDescription] = useState('');
  const [formImageUrl, setFormImageUrl] = useState(DEFAULT_PRODUCT_IMAGE);
  const [formAdditionalImages, setFormAdditionalImages] = useState<string[]>([]);
  const [extraImageInput, setExtraImageInput] = useState('');
  const [formActive, setFormActive] = useState(true);
  const [formError, setFormError] = useState('');
  const [formLoading, setFormLoading] = useState(false);

  // Dedicated Promotion Modal (HU14)
  const [promoProduct, setPromoProduct] = useState<Product | null>(null);
  const [promoType, setPromoType] = useState<PromoType>('percentage');
  const [promoValue, setPromoValue] = useState('');
  const [promoStartDate, setPromoStartDate] = useState('');
  const [promoEndDate, setPromoEndDate] = useState('');
  const [promoError, setPromoError] = useState('');
  const [promoLoading, setPromoLoading] = useState(false);

  const brands = useMemo(() => {
    const set = new Set<string>();
    products.forEach((p) => {
      if (p.brand) set.add(p.brand);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'es'));
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (catFilter !== 'all' && p.category !== catFilter) return false;
      if (brandFilter !== 'all' && p.brand !== brandFilter) return false;
      if (statusFilter === 'active' && !p.active) return false;
      if (statusFilter === 'inactive' && p.active) return false;
      if (q) {
        const text = `${p.name} ${p.brand} ${p.material} ${p.category}`.toLowerCase();
        if (!text.includes(q)) return false;
      }
      return true;
    });
  }, [products, search, catFilter, brandFilter, statusFilter]);

  const openCreateModal = () => {
    setEditingProduct(null);
    setFormName('');
    setFormBrand('');
    setFormCategory('Mountain');
    setFormPrice('');
    setFormStock('5');
    setFormStockMinimo('3');
    setFormMaterial('');
    setFormDescription('');
    setFormImageUrl(DEFAULT_PRODUCT_IMAGE);
    setFormAdditionalImages([]);
    setExtraImageInput('');
    setFormActive(true);
    setFormError('');
    setIsModalOpen(true);
  };

  const openEditModal = (product: Product) => {
    setEditingProduct(product);
    setFormName(product.name);
    setFormBrand(product.brand);
    setFormCategory(product.category);
    setFormPrice(String(product.normalPrice ?? product.originalPrice ?? product.price));
    setFormStock(String(product.stock));
    setFormStockMinimo(String(product.stockMinimo ?? 3));
    setFormMaterial(product.material || '');
    setFormDescription(product.description || '');
    setFormImageUrl(product.imageUrl || DEFAULT_PRODUCT_IMAGE);
    setFormAdditionalImages(Array.isArray(product.additionalImageUrls) ? [...product.additionalImageUrls] : []);
    setExtraImageInput('');
    setFormActive(product.active);
    setFormError('');
    setIsModalOpen(true);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
      setFormError('Formato de imagen no soportado. Usa PNG, JPG o WEBP.');
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setFormError('La imagen excede el tamaño máximo permitido de 2 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setFormImageUrl(reader.result);
        setFormError('');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleAddExtraImageUrl = () => {
    const trimmed = extraImageInput.trim();
    if (!trimmed) return;
    if (formAdditionalImages.length >= 6) {
      setFormError('Puedes agregar máximo 6 imágenes adicionales por producto.');
      return;
    }
    if (trimmed === formImageUrl.trim() || formAdditionalImages.includes(trimmed)) {
      setFormError('Esa imagen ya forma parte de la galería del producto.');
      return;
    }
    setFormAdditionalImages((prev) => [...prev, trimmed]);
    setExtraImageInput('');
    setFormError('');
  };

  const handleExtraFilesUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    const remainingSlots = 6 - formAdditionalImages.length;
    if (remainingSlots <= 0) {
      setFormError('Puedes agregar máximo 6 imágenes adicionales por producto.');
      return;
    }

    const toProcess = files.slice(0, remainingSlots);
    for (const file of toProcess) {
      if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
        setFormError('Formato de imagen no soportado. Usa PNG, JPG o WEBP.');
        continue;
      }
      if (file.size > MAX_IMAGE_BYTES) {
        setFormError('Una de las imágenes excede el tamaño máximo permitido de 2 MB.');
        continue;
      }
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          const dataUrl = reader.result;
          setFormAdditionalImages((prev) =>
            prev.length < 6 && !prev.includes(dataUrl) ? [...prev, dataUrl] : prev,
          );
          setFormError('');
        }
      };
      reader.readAsDataURL(file);
    }
  };

  const handleRemoveExtraImage = (idx: number) => {
    setFormAdditionalImages((prev) => prev.filter((_, i) => i !== idx));
  };

  const handlePromoteExtraImage = (idx: number) => {
    const target = formAdditionalImages[idx];
    if (!target) return;
    const prevMain = formImageUrl.trim();
    setFormImageUrl(target);
    setFormAdditionalImages((prev) => {
      const next = prev.filter((_, i) => i !== idx);
      if (prevMain && prevMain !== target && !next.includes(prevMain)) {
        return [prevMain, ...next];
      }
      return next;
    });
  };

  const handleProductSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    const cleanName = formName.trim();
    const cleanBrand = formBrand.trim();
    const cleanMaterial = formMaterial.trim();
    const cleanDescription = formDescription.trim();
    const cleanImage = formImageUrl.trim() || DEFAULT_PRODUCT_IMAGE;

    const priceNum = Number(formPrice);
    const stockNum = Number(formStock);
    const stockMinNum = Number(formStockMinimo);

    if (cleanName.length < 2) {
      setFormError('El nombre del producto es obligatorio (mín. 2 caracteres).');
      return;
    }
    if (!cleanBrand) {
      setFormError('La marca es obligatoria.');
      return;
    }
    if (!Number.isFinite(priceNum) || priceNum <= 0) {
      setFormError('El precio debe ser mayor a 0 COP.');
      return;
    }
    if (!Number.isInteger(stockNum) || stockNum < 0) {
      setFormError('El stock debe ser un número entero mayor o igual a 0.');
      return;
    }
    if (!Number.isInteger(stockMinNum) || stockMinNum < 0) {
      setFormError('El stock mínimo debe ser un número entero mayor o igual a 0.');
      return;
    }
    if (!cleanMaterial) {
      setFormError('El material / composición del producto es obligatorio.');
      return;
    }
    if (cleanDescription.length < 5) {
      setFormError('Ingresa una descripción de al menos 5 caracteres.');
      return;
    }

    setFormLoading(true);
    if (editingProduct) {
      const res = await updateProduct(editingProduct.id, {
        name: cleanName,
        brand: cleanBrand,
        category: formCategory,
        price: Math.round(priceNum),
        normalPrice: Math.round(priceNum),
        stock: stockNum,
        stockMinimo: stockMinNum,
        material: cleanMaterial,
        description: cleanDescription,
        imageUrl: cleanImage,
        additionalImageUrls: formAdditionalImages.filter((u) => u.trim() && u.trim() !== cleanImage),
        active: formActive,
        strictActiveTarget: formActive,
      });
      setFormLoading(false);
      if (res.ok) {
        setIsModalOpen(false);
        setBanner({ ok: true, text: res.message || 'Producto actualizado correctamente.' });
      } else {
        setFormError(res.error || 'No se pudo actualizar el producto.');
      }
    } else {
      const res = await addProduct({
        name: cleanName,
        brand: cleanBrand,
        category: formCategory,
        price: Math.round(priceNum),
        normalPrice: Math.round(priceNum),
        stock: stockNum,
        stockMinimo: stockMinNum,
        material: cleanMaterial,
        description: cleanDescription,
        specs: { Material: cleanMaterial },
        imageUrl: cleanImage,
        additionalImageUrls: formAdditionalImages.filter((u) => u.trim() && u.trim() !== cleanImage),
        active: formActive,
      });
      setFormLoading(false);
      if (res.ok) {
        setIsModalOpen(false);
        setBanner({ ok: true, text: res.message || 'Producto registrado correctamente.' });
      } else {
        setFormError(res.error || 'No se pudo crear el producto.');
      }
    }
  };

  const getDefaultPromoValueForType = (product: Product, nextType: PromoType): string => {
    if (nextType === 'special_price') {
      if (product.promoType === 'special_price' && product.specialPrice) {
        return String(product.specialPrice);
      }
      const base = Math.round(
        Number(product.normalPrice ?? product.originalPrice ?? product.price ?? 0),
      );
      return base > 1 ? String(Math.max(1, Math.round(base * 0.9))) : '';
    }
    if (product.promoType === 'percentage' && product.discountPercent) {
      return String(product.discountPercent);
    }
    return '10';
  };

  const openPromoModal = (product: Product) => {
    const today = toLocalDateInput(0);
    const nextWeek = toLocalDateInput(7);
    const initialType: PromoType = product.promoType || 'percentage';
    setPromoProduct(product);
    setPromoType(initialType);
    setPromoValue(getDefaultPromoValueForType(product, initialType));
    setPromoStartDate(product.promoStartDate || today);
    setPromoEndDate(product.promoEndDate || nextWeek);
    setPromoError('');
  };

  const handlePromoTypeChange = (nextType: PromoType) => {
    setPromoType(nextType);
    setPromoError('');
    if (promoProduct) {
      setPromoValue(getDefaultPromoValueForType(promoProduct, nextType));
    }
  };

  const handleSavePromo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!promoProduct) return;
    setPromoError('');

    if (!promoProduct.active) {
      setPromoError('Solo los productos activos pueden tener promociones vigentes.');
      return;
    }

    const basePrice = Math.round(
      Number(promoProduct.normalPrice ?? promoProduct.originalPrice ?? promoProduct.price ?? 0),
    );
    const numVal = Number(promoValue);

    if (!promoStartDate || !promoEndDate) {
      setPromoError('Debes indicar fecha de inicio y fecha de finalización.');
      return;
    }
    if (promoEndDate < promoStartDate) {
      setPromoError('La fecha de finalización no puede ser anterior a la fecha de inicio.');
      return;
    }

    if (promoType === 'percentage') {
      if (!Number.isFinite(numVal) || numVal <= 0 || numVal >= 100) {
        setPromoError('El porcentaje de descuento debe estar entre 1% y 99%.');
        return;
      }
    } else {
      if (!Number.isFinite(numVal) || numVal <= 0 || numVal >= basePrice) {
        setPromoError(
          `El precio promocional debe ser mayor a 0 y menor al precio normal (${formatCOP(basePrice)}).`,
        );
        return;
      }
    }

    const cleanVal = Math.round(numVal);
    const promoPrice =
      promoType === 'percentage'
        ? Math.max(1, Math.round(basePrice * (1 - cleanVal / 100)))
        : Math.max(1, cleanVal);

    setPromoLoading(true);
    const res = await updateProduct(promoProduct.id, {
      price: promoPrice,
      originalPrice: basePrice,
      normalPrice: basePrice,
      promoType,
      discountPercent: promoType === 'percentage' ? cleanVal : undefined,
      specialPrice: promoType === 'special_price' ? cleanVal : undefined,
      promoStartDate,
      promoEndDate,
    });
    setPromoLoading(false);

    if (res.ok) {
      setPromoProduct(null);
      setBanner({ ok: true, text: 'Promoción aplicada correctamente.' });
    } else {
      setPromoError(res.error || 'No se pudo guardar la promoción.');
    }
  };

  const handleRemovePromo = async () => {
    if (!promoProduct) return;
    setPromoLoading(true);
    const basePrice = Math.round(
      Number(promoProduct.normalPrice ?? promoProduct.originalPrice ?? promoProduct.price ?? 0),
    );
    const res = await updateProduct(promoProduct.id, {
      price: basePrice,
      normalPrice: basePrice,
      originalPrice: undefined,
      promoType: null,
      discountPercent: undefined,
      specialPrice: undefined,
      promoStartDate: undefined,
      promoEndDate: undefined,
    });
    setPromoLoading(false);
    if (res.ok) {
      setPromoProduct(null);
      setBanner({ ok: true, text: 'Promoción retirada del producto.' });
    } else {
      setPromoError(res.error || 'No se pudo retirar la promoción.');
    }
  };

  const handleToggleActive = async (product: Product) => {
    setBanner(null);
    const res = await toggleProductActive(product.id);
    setBanner({
      ok: res.ok,
      text: res.ok
        ? `${product.name} ahora está ${product.active ? 'inactivo' : 'activo'}.`
        : res.error || 'No se pudo cambiar el estado del producto.',
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-[var(--brand-text)]">
            Administración de catálogo
          </p>
          <h1 className="font-['Barlow_Condensed',sans-serif] font-black text-4xl uppercase text-[var(--text-primary)] mt-1">
            Productos y promociones
          </h1>
        </div>
        <button
          type="button"
          onClick={openCreateModal}
          className="px-5 py-2.5 bg-[var(--brand-action)] hover:bg-[var(--brand-hover)] text-[#0B0D0E] font-bold text-sm rounded-xl transition-colors cursor-pointer"
        >
          + Nuevo producto
        </button>
      </div>

      {banner && (
        <div
          className={`p-3.5 rounded-xl text-xs border flex items-center justify-between ${
            banner.ok
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
              : 'bg-red-500/10 border-red-500/30 text-red-400'
          }`}
        >
          <span>{banner.text}</span>
          <button type="button" onClick={() => setBanner(null)} className="font-bold cursor-pointer">
            ×
          </button>
        </div>
      )}

      {/* Filters */}
      <div className="bg-[var(--bg-panel)] border border-[var(--border-color)] rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar por nombre, marca o material..."
          className="px-3.5 py-2.5 bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-xl text-sm text-[var(--text-primary)]"
        />
        <select
          value={catFilter}
          onChange={(e) => setCatFilter(e.target.value)}
          className="px-3.5 py-2.5 bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-xl text-sm text-[var(--text-primary)]"
        >
          <option value="all">Todas las categorías</option>
          {CATEGORIES.map((c) => (
            <option key={c.key} value={c.key}>
              {c.label}
            </option>
          ))}
        </select>
        <select
          value={brandFilter}
          onChange={(e) => setBrandFilter(e.target.value)}
          className="px-3.5 py-2.5 bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-xl text-sm text-[var(--text-primary)]"
        >
          <option value="all">Todas las marcas</option>
          {brands.map((b) => (
            <option key={b} value={b}>
              {b}
            </option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
          className="px-3.5 py-2.5 bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-xl text-sm text-[var(--text-primary)]"
        >
          <option value="all">Todos los estados</option>
          <option value="active">Activos</option>
          <option value="inactive">Inactivos</option>
        </select>
      </div>

      {/* Table */}
      <div className="bg-[var(--bg-panel)] border border-[var(--border-color)] rounded-2xl overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="text-xs uppercase tracking-wider text-[var(--text-muted)] border-b border-[var(--border-color)]">
            <tr>
              <th className="py-3.5 px-4">Producto</th>
              <th className="py-3.5 px-3">Categoría / Material</th>
              <th className="py-3.5 px-3 text-right">Precio</th>
              <th className="py-3.5 px-3 text-right">Stock</th>
              <th className="py-3.5 px-3">Estado</th>
              <th className="py-3.5 px-4 text-right">Acciones</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-color)]">
            {filteredProducts.map((p) => {
              const resolved = resolveProductPricing(p);
              const promoActive = isPromotionActive(p);
              const lowStock = p.active && p.stock <= p.stockMinimo;

              return (
                <tr key={p.id} className="hover:bg-[var(--surface-subtle)]/40">
                  <td className="py-3 px-4">
                    <div className="flex items-center gap-3">
                      <img
                        src={p.imageUrl || DEFAULT_PRODUCT_IMAGE}
                        alt={p.name}
                        referrerPolicy="no-referrer"
                        className="w-11 h-11 rounded-lg object-cover bg-[#EEF1EF] border border-[var(--border-color)] shrink-0"
                      />
                      <div>
                        <p className="font-semibold text-[var(--text-primary)]">{p.name}</p>
                        <p className="tabular-nums text-xs text-[var(--text-muted)]">
                          {p.brand} · {1 + (p.additionalImageUrls?.length || 0)} fotos
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="py-3 px-3">
                    <p className="text-xs font-semibold text-[var(--text-primary)]">
                      {CATEGORY_LABELS[p.category] || p.category}
                    </p>
                    <p className="text-xs text-[var(--text-muted)] max-w-[200px] truncate">
                      {p.material}
                    </p>
                  </td>
                  <td className="py-3 px-3 text-right">
                    <p className="tabular-nums font-bold text-[var(--text-primary)]">
                      {formatCOP(resolved.price)}
                    </p>
                    {promoActive && resolved.originalPrice && (
                      <p className="tabular-nums text-[11px] text-[var(--brand-text)]">
                        Promo hasta {p.promoEndDate}
                      </p>
                    )}
                  </td>
                  <td className="tabular-nums py-3 px-3 text-right">
                    <span
                      className={`font-semibold ${
                        p.stock === 0
                          ? 'text-red-400'
                          : lowStock
                            ? 'text-amber-400'
                            : 'text-[var(--text-primary)]'
                      }`}
                    >
                      {p.stock}
                    </span>
                    <p className="text-[11px] text-[var(--text-muted)]">mín. {p.stockMinimo}</p>
                  </td>
                  <td className="py-3 px-3">
                    <span
                      className={`text-xs font-semibold px-2 py-0.5 rounded border ${
                        p.active
                          ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                          : 'bg-zinc-500/10 text-[var(--text-muted)] border-[var(--border-color)]'
                      }`}
                    >
                      {p.active ? 'Activo' : 'Inactivo'}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right whitespace-nowrap space-x-1.5">
                    <button
                      type="button"
                      onClick={() => openEditModal(p)}
                      className="px-2.5 py-1.5 border border-[var(--border-color)] hover:bg-[var(--surface-subtle)] text-xs font-semibold text-[var(--text-primary)] rounded-lg cursor-pointer"
                    >
                      Editar
                    </button>
                    <button
                      type="button"
                      onClick={() => openPromoModal(p)}
                      className="px-2.5 py-1.5 border border-[var(--brand-action)]/40 text-xs font-semibold text-[var(--brand-text)] hover:bg-[var(--brand-action)]/10 rounded-lg cursor-pointer"
                    >
                      Promoción
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleToggleActive(p)}
                      className="px-2.5 py-1.5 border border-[var(--border-color)] text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] rounded-lg cursor-pointer"
                    >
                      {p.active ? 'Desactivar' : 'Activar'}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Create / Edit Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[var(--bg-panel)] border border-[var(--border-color)] rounded-2xl w-full max-w-xl p-6 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-5">
              <h2 className="font-['Barlow_Condensed',sans-serif] font-black text-3xl uppercase text-[var(--text-primary)]">
                {editingProduct ? 'Editar producto' : 'Registrar producto'}
              </h2>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="text-lg font-bold text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                ×
              </button>
            </div>

            <form onSubmit={handleProductSave} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1">
                    Nombre *
                  </label>
                  <input
                    type="text"
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-xl text-sm text-[var(--text-primary)]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1">
                    Marca *
                  </label>
                  <input
                    type="text"
                    value={formBrand}
                    onChange={(e) => setFormBrand(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-xl text-sm text-[var(--text-primary)]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1">
                    Categoría *
                  </label>
                  <select
                    value={formCategory}
                    onChange={(e) => setFormCategory(e.target.value)}
                    className="w-full px-3 py-2.5 bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-xl text-sm text-[var(--text-primary)]"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c.key} value={c.key}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1">
                    Stock *
                  </label>
                  <input
                    type="number"
                    min={0}
                    step={1}
                    value={formStock}
                    onChange={(e) => setFormStock(e.target.value)}
                    className="tabular-nums w-full px-3 py-2.5 bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-xl text-sm text-[var(--text-primary)]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1">
                    Stock mín. *
                  </label>
                  <input
                    type="number"
                    min={0}
                    step={1}
                    value={formStockMinimo}
                    onChange={(e) => setFormStockMinimo(e.target.value)}
                    className="tabular-nums w-full px-3 py-2.5 bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-xl text-sm text-[var(--text-primary)]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1">
                    Precio normal (COP) *
                  </label>
                  <input
                    type="number"
                    min={1}
                    step={1}
                    value={formPrice}
                    onChange={(e) => setFormPrice(e.target.value)}
                    className="tabular-nums w-full px-3.5 py-2.5 bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-xl text-sm text-[var(--text-primary)]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1">
                    Material / Composición *
                  </label>
                  <input
                    type="text"
                    value={formMaterial}
                    onChange={(e) => setFormMaterial(e.target.value)}
                    placeholder="Ej. Carbono FACT 11m / Aluminio 6061"
                    className="w-full px-3.5 py-2.5 bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-xl text-sm text-[var(--text-primary)]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1">
                  Descripción *
                </label>
                <textarea
                  rows={3}
                  value={formDescription}
                  onChange={(e) => setFormDescription(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-xl text-sm text-[var(--text-primary)] resize-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1">
                    Imagen principal (URL o ruta)
                  </label>
                  <input
                    type="text"
                    value={formImageUrl}
                    onChange={(e) => setFormImageUrl(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-xl text-sm text-[var(--text-primary)]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1">
                    O subir imagen principal (PNG/JPG/WEBP ≤ 2MB)
                  </label>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleFileUpload}
                    className="w-full text-xs text-[var(--text-secondary)] file:mr-2 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-[var(--surface-subtle)] file:text-[var(--text-primary)] file:font-semibold"
                  />
                </div>
              </div>

              <div className="bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-xl p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    Galería adicional ({formAdditionalImages.length}/6)
                  </p>
                  <label className="text-xs font-semibold text-[var(--brand-text)] hover:underline cursor-pointer">
                    + Subir fotos
                    <input
                      type="file"
                      multiple
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handleExtraFilesUpload}
                      className="sr-only"
                    />
                  </label>
                </div>

                <div className="flex gap-2">
                  <input
                    type="text"
                    value={extraImageInput}
                    onChange={(e) => setExtraImageInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddExtraImageUrl();
                      }
                    }}
                    placeholder="Agregar URL o ruta /catalog/... de otra vista"
                    className="flex-1 px-3 py-2 bg-[var(--bg-panel)] border border-[var(--border-color)] rounded-lg text-xs text-[var(--text-primary)]"
                  />
                  <button
                    type="button"
                    onClick={handleAddExtraImageUrl}
                    className="px-3.5 py-2 bg-[var(--surface-subtle)] hover:bg-[var(--surface-strong)] border border-[var(--border-color)] text-xs font-semibold text-[var(--text-primary)] rounded-lg cursor-pointer"
                  >
                    Agregar
                  </button>
                </div>

                <div className="flex items-center gap-2.5 overflow-x-auto pb-1">
                  <div className="relative w-16 h-16 rounded-lg overflow-hidden border-2 border-[var(--brand-action)] bg-[#EEF1EF] shrink-0">
                    <img
                      src={formImageUrl || DEFAULT_PRODUCT_IMAGE}
                      alt="Imagen principal"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                    <span className="absolute bottom-0 inset-x-0 bg-[#0B0D0E]/80 text-[10px] font-bold text-[var(--brand-action)] text-center py-0.5">
                      Principal
                    </span>
                  </div>
                  {formAdditionalImages.map((url, idx) => (
                    <div
                      key={`${url}-${idx}`}
                      className="relative group w-16 h-16 rounded-lg overflow-hidden border border-[var(--border-color)] bg-[#EEF1EF] shrink-0"
                    >
                      <img
                        src={url}
                        alt={`Vista adicional ${idx + 1}`}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                      <button
                        type="button"
                        onClick={() => handleRemoveExtraImage(idx)}
                        aria-label={`Eliminar imagen ${idx + 1}`}
                        className="absolute top-0.5 right-0.5 w-5 h-5 rounded-full bg-red-600/90 text-white text-xs font-bold flex items-center justify-center cursor-pointer"
                      >
                        ×
                      </button>
                      <button
                        type="button"
                        onClick={() => handlePromoteExtraImage(idx)}
                        title="Usar como principal"
                        className="absolute bottom-0 inset-x-0 bg-[#0B0D0E]/80 text-[10px] font-semibold text-white text-center py-0.5 opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                      >
                        Principal
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={formActive}
                  onChange={(e) => setFormActive(e.target.checked)}
                  className="accent-[var(--brand-action)] w-4 h-4"
                />
                Producto activo en el catálogo
              </label>

              {formError && <p className="text-xs text-red-400" role="alert">{formError}</p>}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2.5 border border-[var(--border-color)] text-xs font-semibold text-[var(--text-secondary)] rounded-xl cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={formLoading}
                  className="px-5 py-2.5 bg-[var(--brand-action)] hover:bg-[var(--brand-hover)] text-[#0B0D0E] text-xs font-bold rounded-xl cursor-pointer disabled:opacity-60"
                >
                  {formLoading ? 'Guardando...' : 'Guardar producto'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Promotion Modal (HU14) */}
      {promoProduct && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[var(--bg-panel)] border border-[var(--border-color)] rounded-2xl w-full max-w-md p-6">
            <div className="flex items-center justify-between mb-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-[var(--brand-text)]">
                  Configurar promoción
                </p>
                <h2 className="font-['Barlow_Condensed',sans-serif] font-black text-2xl uppercase text-[var(--text-primary)]">
                  {promoProduct.name}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setPromoProduct(null)}
                className="text-lg font-bold text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                ×
              </button>
            </div>

            {!promoProduct.active ? (
              <div className="space-y-4">
                <p className="text-sm text-amber-400">
                  Solo los productos activos pueden tener promociones vigentes. Activa este producto antes de configurar un descuento.
                </p>
                <button
                  type="button"
                  onClick={() => setPromoProduct(null)}
                  className="w-full py-2.5 border border-[var(--border-color)] text-xs font-semibold rounded-xl cursor-pointer"
                >
                  Cerrar
                </button>
              </div>
            ) : (
              <form onSubmit={handleSavePromo} className="space-y-4">
                <p className="tabular-nums text-xs text-[var(--text-secondary)]">
                  Precio normal actual:{' '}
                  <strong className="text-[var(--text-primary)]">
                    {formatCOP(promoProduct.normalPrice ?? promoProduct.originalPrice ?? promoProduct.price)}
                  </strong>
                </p>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => handlePromoTypeChange('percentage')}
                    className={`py-2.5 rounded-xl text-xs font-bold border cursor-pointer ${
                      promoType === 'percentage'
                        ? 'bg-[var(--brand-action)] text-[#0B0D0E] border-[var(--brand-action)]'
                        : 'bg-[var(--bg-primary)] text-[var(--text-secondary)] border-[var(--border-color)]'
                    }`}
                  >
                    Porcentaje (%)
                  </button>
                  <button
                    type="button"
                    onClick={() => handlePromoTypeChange('special_price')}
                    className={`py-2.5 rounded-xl text-xs font-bold border cursor-pointer ${
                      promoType === 'special_price'
                        ? 'bg-[var(--brand-action)] text-[#0B0D0E] border-[var(--brand-action)]'
                        : 'bg-[var(--bg-primary)] text-[var(--text-secondary)] border-[var(--border-color)]'
                    }`}
                  >
                    Precio especial (COP)
                  </button>
                </div>

                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1">
                    {promoType === 'percentage'
                      ? 'Porcentaje de descuento (1 – 99%)'
                      : 'Precio promocional (COP)'}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={promoType === 'percentage' ? 99 : undefined}
                    value={promoValue}
                    onChange={(e) => setPromoValue(e.target.value)}
                    className="tabular-nums w-full px-3.5 py-2.5 bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-xl text-sm text-[var(--text-primary)]"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1">
                      Fecha inicio *
                    </label>
                    <input
                      type="date"
                      value={promoStartDate}
                      onChange={(e) => setPromoStartDate(e.target.value)}
                      className="tabular-nums w-full px-3 py-2.5 bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-xl text-sm text-[var(--text-primary)]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1">
                      Fecha fin *
                    </label>
                    <input
                      type="date"
                      value={promoEndDate}
                      onChange={(e) => setPromoEndDate(e.target.value)}
                      className="tabular-nums w-full px-3 py-2.5 bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-xl text-sm text-[var(--text-primary)]"
                    />
                  </div>
                </div>

                {promoError && <p className="text-xs text-red-400" role="alert">{promoError}</p>}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                  {promoProduct.promoType ? (
                    <button
                      type="button"
                      disabled={promoLoading}
                      onClick={() => void handleRemovePromo()}
                      className="px-3.5 py-2 bg-red-500/10 text-red-400 border border-red-500/30 text-xs font-semibold rounded-xl cursor-pointer"
                    >
                      Quitar promoción
                    </button>
                  ) : (
                    <span />
                  )}
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setPromoProduct(null)}
                      className="px-4 py-2 border border-[var(--border-color)] text-xs font-semibold text-[var(--text-secondary)] rounded-xl cursor-pointer"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={promoLoading}
                      className="px-4 py-2 bg-[var(--brand-action)] hover:bg-[var(--brand-hover)] text-[#0B0D0E] text-xs font-bold rounded-xl cursor-pointer disabled:opacity-60"
                    >
                      {promoLoading ? 'Aplicando...' : 'Aplicar promoción'}
                    </button>
                  </div>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
