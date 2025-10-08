import React, { useEffect, useMemo, useState } from 'react';

/**
 * Componente universal para produtos AliExpress DS
 * - Gera seletores de variantes de forma dinâmica (Cor/Plugue/Envio de/etc.)
 * - Desabilita combinações sem estoque
 * - Exibe preço/estoque, pedido mínimo, frete, galeria e descrição
 * - Bootstrap 5
 */
export default function ProductViewUniversal({
  productId,
  apiBase = 'https://meuapp-ali.loca.lt',
  defaults = { country: 'BR', currency: 'BRL', lang: 'PT', qty: 1 },
}) {
  // ---- Hooks (ordem fixa) ----
  const [loading, setLoading] = useState(true);
  const [productJson, setProductJson] = useState(null);
  const [error, setError] = useState('');

  // seleção dinâmica: { [property_id]: value_id }
  const [selections, setSelections] = useState({});
  const [qty, setQty] = useState(defaults.qty || 1);

  const [heroImage, setHeroImage] = useState('');
  const [shippingLoading, setShippingLoading] = useState(false);
  const [shippingData, setShippingData] = useState(null);
  const [shippingError, setShippingError] = useState('');

  // ---- fetch do produto ----
  useEffect(() => {
    let mounted = true;
    (async () => {
      setLoading(true);
      setError('');
      setProductJson(null);
      setSelections({});
      setShippingData(null);
      setShippingError('');
      setHeroImage('');

      try {
        const resp = await fetch(`${apiBase}/ds/products/${productId}`);
        const data = await resp.json();
        if (!resp.ok || !data?.ok) {
          throw new Error(data?.error || 'Falha ao buscar produto');
        }
        if (mounted) setProductJson(data);
      } catch (e) {
        if (mounted) setError(e.message || String(e));
      } finally {
        if (mounted) setLoading(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [apiBase, productId]);

  // ---- parsing estável/dinâmico ----
  const parsed = useMemo(() => {
    const result =
      productJson?.data?.data?.aliexpress_ds_product_get_response?.result;
    if (!result) return null;

    const base = result.ae_item_base_info_dto || {};
    const gallery =
      (result.ae_multimedia_info_dto?.image_urls || '')
        .split(';')
        .map((s) => s.trim())
        .filter(Boolean) || [];

    // Normaliza SKUs e propriedades
    const skus = (result.ae_item_sku_info_dtos || []).map((s) => {
      const rawProps = s.aeop_s_k_u_propertys || [];
      const props = rawProps.map((p) => ({
        pid: String(p.sku_property_id),
        pname: (p.sku_property_name || '').trim(),
        vid: String(p.property_value_id),
        vname: (
          (p.property_value_definition_name ?? p.sku_property_value) ||
          ''
        ).trim(),
        image: p.sku_image || '',
      }));
      // chave canônica ordenada por pid (ex.: "136:200003938|200007763:203054829|200009209:200660852")
      const key = props
        .slice()
        .sort((a, b) => a.pid.localeCompare(b.pid))
        .map((p) => `${p.pid}:${p.vid}`)
        .join('|');
      return {
        ...s,
        props,
        __key: key,
        stock: Number(s.sku_available_stock || 0),
        currency: (s.currency_code || 'BRL').toUpperCase(),
        priceNow:
          s.offer_sale_price != null
            ? Number(s.offer_sale_price)
            : Number(s.sku_price || 0),
        priceOriginal: Number(s.sku_price || 0),
        minOrder: Number(s.sku_bulk_order || 0),
      };
    });

    // Mapa das dimensões (propriedades)
    const propMap = new Map(); // pid -> { id, name, values: Map(vid -> {id,name,image}) }
    skus.forEach((sku) => {
      sku.props.forEach((p) => {
        if (!propMap.has(p.pid)) {
          propMap.set(p.pid, {
            id: p.pid,
            name: p.pname || `Prop ${p.pid}`,
            values: new Map(),
          });
        }
        const entry = propMap.get(p.pid);
        if (!entry.values.has(p.vid)) {
          entry.values.set(p.vid, {
            id: p.vid,
            name: p.vname,
            image: p.image || '',
          });
        }
      });
    });

    // Ordena dimensões: primeiro as que têm imagens (ex.: “Cor”), depois por nome
    const dimensions = Array.from(propMap.values()).sort((a, b) => {
      const aHasImage = Array.from(a.values.values()).some((v) => v.image);
      const bHasImage = Array.from(b.values.values()).some((v) => v.image);
      if (aHasImage !== bHasImage) return aHasImage ? -1 : 1;
      return a.name.localeCompare(b.name, 'pt-BR');
    });

    // Índice rápido por chave
    const skuIndex = new Map();
    skus.forEach((s) => skuIndex.set(s.__key, s));

    return {
      base,
      result,
      gallery,
      skus,
      dimensions,
      skuIndex,
      store: result.ae_store_info || null,
      attrs: result.ae_item_properties || [],
      logistics: result.logistics_info_dto || null,
    };
  }, [productJson]);

  // ---- auto-seleção inicial ----
  useEffect(() => {
    if (!parsed) return;
    setHeroImage(parsed.gallery[0] || '');

    // Se alguma dimensão tiver 1 opção só, pré-seleciona
    const initial = {};
    parsed.dimensions.forEach((d) => {
      const vals = Array.from(d.values.values());
      if (vals.length === 1) {
        initial[d.id] = vals[0].id;
        if (vals[0].image) setHeroImage(vals[0].image);
      }
    });
    setSelections((prev) => ({ ...initial, ...prev }));
  }, [parsed]);

  // ---- helpers ----
  const money = (v, currency = 'BRL') => {
    const n = Number(v);
    if (Number.isNaN(n)) return v;
    return new Intl.NumberFormat('pt-BR', {
      style: 'currency',
      currency,
      maximumFractionDigits: 2,
    }).format(n);
  };

  const safeParseMobileDetail = (jsonStr) => {
    try {
      const obj = JSON.parse(jsonStr);
      return obj?.moduleList || [];
    } catch {
      return [];
    }
  };
  const detailHtml = (html) => ({ __html: html || '' });

  // Verifica se existe um SKU com (selections exceto pid) + (pid=vid) e estoque > 0
  const isOptionAvailable = (pid, vid) => {
    if (!parsed) return false;
    return parsed.skus.some((sku) => {
      if (sku.stock <= 0) return false;
      // precisa bater todos os pares selecionados, trocando o pid pelo vid testado
      return parsed.dimensions.every((dim) => {
        const checkPid = dim.id;
        const chosenVid =
          checkPid === pid
            ? String(vid)
            : selections[checkPid] && String(selections[checkPid]);
        // pegar o valor real do SKU para esse pid
        const p = sku.props.find((pp) => pp.pid === checkPid);
        if (!p) return false;
        return chosenVid ? String(p.vid) === String(chosenVid) : true;
      });
    });
  };

  // SKU selecionado (apenas quando todas as dimensões tiverem seleção)
  const selectedSku = useMemo(() => {
    if (!parsed) return null;
    // precisa selecionar todas as dimensões
    const allChosen = parsed.dimensions.every((d) => selections[d.id]);
    if (!allChosen) return null;

    // monta a chave canônica e busca
    const key = parsed.dimensions
      .slice()
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((d) => `${d.id}:${String(selections[d.id])}`)
      .join('|');

    const sku = parsed.skuIndex.get(key) || null;
    return sku || null;
  }, [parsed, selections]);

  // ---- ações ----
  async function fetchShipping() {
    if (!selectedSku?.sku_id) {
      setShippingError('Selecione todas as opções para cotar o frete.');
      return;
    }
    setShippingLoading(true);
    setShippingError('');
    setShippingData(null);
    try {
      const url = `${apiBase}/ds/frete/${productId}/${
        selectedSku.sku_id
      }?country=${encodeURIComponent(
        defaults.country || 'BR'
      )}&currency=${encodeURIComponent(
        defaults.currency || 'BRL'
      )}&lang=${encodeURIComponent(defaults.lang || 'PT')}
      &qnt=${qty}`;
      const resp = await fetch(url);
      const data = await resp.json();
      if (!resp.ok || !data) throw new Error('Falha ao cotar frete');
      setShippingData(data);
    } catch (e) {
      setShippingError(e.message || String(e));
    } finally {
      setShippingLoading(false);
    }
  }

  const renderShipping = (data, currentCurrency) => {
    if (!data) return null;
    const core = data.direta || data;
    const maybeResult =
      core?.data?.aliexpress_ds_freight_query_response?.result ||
      core?.aliexpress_ds_freight_query_response?.result ||
      core?.result ||
      core;

    const services =
      maybeResult?.aeop_freight_calculate_result_for_buyer_d_t_o_list ||
      maybeResult?.aeopFreightCalculateResultForBuyerDTOList ||
      maybeResult?.freight_result_list ||
      null;

    if (Array.isArray(services) && services.length > 0) {
      return (
        <div className="table-responsive">
          <table className="table table-sm align-middle">
            <thead>
              <tr>
                <th>Serviço</th>
                <th>Prazo (dias)</th>
                <th>Frete</th>
                <th>Impostos</th>
                <th>Total</th>
              </tr>
            </thead>
            <tbody>
              {services.map((s, i) => {
                const name =
                  s.service_name ||
                  s.serviceName ||
                  s.logistics_service_name ||
                  s.logisticsServiceName ||
                  `Opção ${i + 1}`;
                const days =
                  s.delivery_time ||
                  s.deliveryTime ||
                  s.estimated_delivery_time ||
                  s.estimatedDeliveryTime ||
                  '-';
                const shipFee =
                  s.freight ||
                  s.shipping_fee ||
                  s.shippingFee ||
                  s.totalFreight ||
                  0;
                const tax = s.tax || s.estimateTax || 0;
                const currency = (
                  s.currency ||
                  s.currency_code ||
                  currentCurrency ||
                  'BRL'
                ).toUpperCase();
                const total = Number(shipFee || 0) + Number(tax || 0);
                return (
                  <tr key={`${name}-${i}`}>
                    <td>{name}</td>
                    <td>{days}</td>
                    <td>{money(shipFee, currency)}</td>
                    <td>{money(tax, currency)}</td>
                    <td className="fw-semibold">{money(total, currency)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      );
    }

    return (
      <div className="alert alert-info">
        Não reconheci o formato de frete. Resposta bruta:
        <pre className="bg-light p-3 rounded small mt-2 overflow-auto">
          {JSON.stringify(core, null, 2)}
        </pre>
      </div>
    );
  };

  // ---- render ----
  if (loading) {
    return (
      <div className="container py-5">
        <div className="text-center">Carregando produto…</div>
      </div>
    );
  }
  if (error || !parsed) {
    return (
      <div className="container py-5">
        <div className="alert alert-danger">
          Erro ao carregar produto: {error || 'Dados inválidos'}
        </div>
      </div>
    );
  }

  const { base, gallery, dimensions, attrs, store, logistics } = parsed;
  const title = base.subject || `Produto ${productId}`;
  const rating = Number(base.avg_evaluation_rating || 0);
  const sales = base.sales_count ? Number(base.sales_count) : 0;

  const currentCurrency = (
    selectedSku?.currency || dimensions.length === 0 ? 'BRL' : 'BRL'
  ).toUpperCase();
  const priceNow = selectedSku?.priceNow;
  const priceOriginal = selectedSku?.priceOriginal;

  const selectedSkuOut = selectedSku && selectedSku.stock <= 0;

  return (
    <div className="container py-4">
      <div className="row g-4">
        <div className="col-12">
          <h1 className="h4 mb-1">{title}</h1>
          <div className="d-flex flex-wrap gap-3 text-muted small">
            {rating > 0 && (
              <span>
                ⭐ {rating.toFixed(1)}{' '}
                {base.evaluation_count ? `(${base.evaluation_count})` : ''}
              </span>
            )}
            {sales > 0 && <span>Vendas: {sales}</span>}
            {store?.store_name && (
              <span>
                Loja: <strong>{store.store_name}</strong> (⭐{' '}
                {store.item_as_described_rating || '-'} / 🚚{' '}
                {store.shipping_speed_rating || '-'} / 💬{' '}
                {store.communication_rating || '-'})
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="row g-4 mt-2">
        {/* Imagem principal + galeria */}
        <div className="col-lg-6">
          <div className="border rounded p-2 mb-3 text-center">
            {heroImage ? (
              <img
                src={heroImage}
                alt="Imagem do produto"
                className="img-fluid"
                style={{ maxHeight: 500, objectFit: 'contain' }}
              />
            ) : (
              <div className="text-muted">Sem imagem</div>
            )}
          </div>
          <div className="d-flex flex-wrap gap-2">
            {gallery.map((img) => (
              <button
                key={img}
                type="button"
                className={`btn btn-sm ${
                  heroImage === img ? 'btn-primary' : 'btn-outline-secondary'
                }`}
                onClick={() => setHeroImage(img)}
              >
                <img
                  src={img}
                  alt="thumb"
                  style={{ width: 48, height: 48, objectFit: 'cover' }}
                />
              </button>
            ))}
          </div>
        </div>

        {/* Painel de compra */}
        <div className="col-lg-6">
          <div className="card shadow-sm">
            <div className="card-body">
              {/* Preço/estoque */}
              <div className="mb-3">
                {selectedSku ? (
                  <>
                    <div className="fs-4 fw-bold">
                      {money(
                        priceNow ?? 0,
                        selectedSku.currency || currentCurrency
                      )}
                    </div>
                    {!!priceOriginal && priceOriginal > (priceNow ?? 0) && (
                      <div className="text-muted text-decoration-line-through">
                        {money(
                          priceOriginal,
                          selectedSku.currency || currentCurrency
                        )}
                      </div>
                    )}
                    <div className="small text-muted">
                      {selectedSkuOut ? (
                        <span className="text-danger fw-semibold">
                          Sem estoque
                        </span>
                      ) : (
                        <>
                          {selectedSku.stock} unidades em estoque
                          {selectedSku.price_include_tax
                            ? ' (preço inclui impostos)'
                            : ''}
                        </>
                      )}
                      {selectedSku.minOrder > 0 && (
                        <>
                          {' '}
                          &nbsp;• Pedido mínimo: {selectedSku.minOrder}{' '}
                          unidade(s)
                        </>
                      )}
                    </div>
                  </>
                ) : (
                  <div className="text-muted">
                    Selecione todas as opções para ver o preço/estoque do SKU.
                  </div>
                )}
              </div>

              {/* Seletores dinâmicos de propriedades */}
              {dimensions.map((dim) => {
                const values = Array.from(dim.values.values());
                const selectedVid =
                  selections[dim.id] && String(selections[dim.id]);
                const hasImage = values.some((v) => v.image);
                return (
                  <div className="mb-3" key={dim.id}>
                    <label className="form-label fw-semibold">{dim.name}</label>
                    <div className="d-flex flex-wrap gap-2">
                      {values.map((val) => {
                        const active = selectedVid === String(val.id);
                        const available = isOptionAvailable(dim.id, val.id);
                        return (
                          <button
                            key={val.id}
                            type="button"
                            className={`btn btn-sm ${
                              active ? 'btn-primary' : 'btn-outline-secondary'
                            }`}
                            disabled={!available}
                            onClick={() => {
                              setSelections((prev) => {
                                const next = {
                                  ...prev,
                                  [dim.id]: String(val.id),
                                };
                                // se o valor tiver imagem, atualiza hero
                                if (val.image) setHeroImage(val.image);
                                return next;
                              });
                            }}
                            title={val.name}
                            style={{ opacity: available ? 1 : 0.6 }}
                          >
                            {hasImage && val.image ? (
                              <img
                                src={val.image}
                                alt={val.name}
                                style={{
                                  width: 28,
                                  height: 28,
                                  borderRadius: 4,
                                  objectFit: 'cover',
                                  marginRight: 6,
                                }}
                              />
                            ) : null}
                            {val.name}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}

              {/* Quantidade */}
              <div className="mb-3">
                <label className="form-label fw-semibold">Quantidade</label>
                <div className="input-group" style={{ maxWidth: 220 }}>
                  <button
                    className="btn btn-outline-secondary"
                    type="button"
                    onClick={() => setQty((q) => Math.max(1, q - 1))}
                  >
                    −
                  </button>
                  <input
                    type="number"
                    min={1}
                    step={1}
                    className="form-control"
                    value={qty}
                    onChange={(e) =>
                      setQty(Math.max(1, Number(e.target.value) || 1))
                    }
                  />
                  <button
                    className="btn btn-outline-secondary"
                    type="button"
                    onClick={() => setQty((q) => q + 1)}
                  >
                    +
                  </button>
                </div>
              </div>

              {/* Frete */}
              <div className="mb-3">
                <div className="d-flex align-items-center gap-2">
                  <button
                    type="button"
                    className="btn btn-success"
                    onClick={fetchShipping}
                    disabled={!selectedSku || shippingLoading || selectedSkuOut}
                  >
                    {shippingLoading ? 'Calculando frete…' : 'Calcular frete'}
                  </button>
                  {logistics?.delivery_time ? (
                    <span className="text-muted small">
                      Prazo base:{' '}
                      <strong>{logistics.delivery_time} dias</strong>
                    </span>
                  ) : null}
                </div>

                <div className="mt-3">
                  {shippingError && (
                    <div className="alert alert-warning">{shippingError}</div>
                  )}
                  {shippingData &&
                    renderShipping(
                      shippingData,
                      selectedSku?.currency || currentCurrency
                    )}
                </div>
              </div>

              {/* Ações */}
              <div className="d-grid gap-2">
                <button
                  className="btn btn-primary btn-lg"
                  type="button"
                  disabled={!selectedSku || selectedSkuOut}
                  onClick={() => {
                    if (!selectedSku) return;
                    alert(
                      `Adicionar ao carrinho:\nSKU: ${selectedSku.sku_attr}\nQtd: ${qty}\nChave: ${selectedSku.__key}`
                    );
                  }}
                >
                  Adicionar ao carrinho
                </button>
                <button
                  className="btn btn-outline-primary"
                  type="button"
                  disabled={!selectedSku || selectedSkuOut}
                  onClick={() => {
                    if (!selectedSku) return;
                    alert(
                      `Comprar agora:\nSKU: ${selectedSku.sku_attr}\nQtd: ${qty}`
                    );
                  }}
                >
                  Comprar agora
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Especificações */}
      {attrs.length > 0 && (
        <div className="row g-4 mt-4">
          <div className="col-12">
            <h2 className="h5">Especificações</h2>
            <div className="table-responsive">
              <table className="table table-sm">
                <tbody>
                  {attrs.map((a, idx) => (
                    <tr key={`${a.attr_name}-${idx}`}>
                      <th style={{ width: 240 }}>{a.attr_name}</th>
                      <td>{a.attr_value}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Descrição */}
      <div className="row g-4 mt-2">
        <div className="col-12">
          <h2 className="h5">Descrição</h2>
          {base.mobile_detail &&
            safeParseMobileDetail(base.mobile_detail).length > 0 && (
              <div className="mb-3">
                {safeParseMobileDetail(base.mobile_detail).map((mod, idx) => {
                  if (mod.type === 'text') {
                    return (
                      <p key={`md_text_${idx}`} className="mb-2">
                        {mod.data?.content}
                      </p>
                    );
                  }
                  if (mod.type === 'image' && mod.data?.url) {
                    return (
                      <p key={`md_img_${idx}`}>
                        <img
                          src={mod.data.url}
                          alt={`md_${idx}`}
                          className="img-fluid"
                        />
                      </p>
                    );
                  }
                  return null;
                })}
              </div>
            )}
        </div>
      </div>
    </div>
  );
}
