// ==UserScript==
// @name         SAP C4C - Auto-refresh Plus
// @version      2.26.003
// @description  Autorrefresco y mejoras visuales para tickets en SAP C4C.
// @author       Darz
// @match        https://*.crm.ondemand.com/*
// @run-at       document-start
// @grant        none
// @updateURL    https://raw.githubusercontent.com/D-a-r-z/sap-c4c-autorefreshplus/main/sap-c4c-autorefreshplus.user.js
// @downloadURL  https://raw.githubusercontent.com/D-a-r-z/sap-c4c-autorefreshplus/main/sap-c4c-autorefreshplus.user.js
// ==/UserScript==

(function() {
    'use strict';

    // =========================================================================
    // 1. METADATOS Y CONTROL DE VERSIÓN / INSTANCIA ÚNICA
    // =========================================================================
    const SCRIPT_VERSION = '2.26.003';
    const SCRIPT_BUILD   = 2260003; // Representación numérica para comparación secuencial

    if (typeof window.__c4cARInstance !== 'undefined' && window.__c4cARInstance >= SCRIPT_BUILD) {
        return;
    }

    window.__c4cARDispose?.();

    // Cancelar cualquier temporizador, worker u observador previo en la ventana
    if (window.__c4cARTimer) {
        clearInterval(window.__c4cARTimer);
        window.__c4cARTimer = null;
    }
    if (window.__c4cARWorker) {
        try { window.__c4cARWorker.terminate(); } catch (e) {}
        window.__c4cARWorker = null;
    }
    if (window.__c4cARObserver) {
        try { window.__c4cARObserver.disconnect(); } catch (e) {}
        window.__c4cARObserver = null;
    }

    window.__c4cARInstance = SCRIPT_BUILD;

    // =========================================================================
    // 2. CONFIGURACIÓN Y ESTADO GLOBAL
    // =========================================================================
    const STORAGE_KEY_INTERVALO = 'c4c_autorefresh_intervalo';
    const INTERVALO_DEFAULT = 180; // 3 minutos exactamente (180 segundos)
    const INTERVALOS_VALIDOS = [20, 30, 60, 120, 180, 300, 600];

    function obtenerIntervaloInicial() {
        let guardado;
        try { guardado = localStorage.getItem(STORAGE_KEY_INTERVALO); } catch { return INTERVALO_DEFAULT; }
        if (!guardado) return INTERVALO_DEFAULT;

        const num = parseInt(guardado, 10);
        return INTERVALOS_VALIDOS.includes(num) ? num : INTERVALO_DEFAULT;
    }

    let intervaloSegundos = obtenerIntervaloInicial();
    let proximoRefresco = Date.now() + (intervaloSegundos * 1000);
    let autoRefreshActivo = true;
    let refrescoEnCurso = false; // Mutex anti-solapamiento de refrescos
    let filtroEnCurso = false;
    let errorLeer = '';
    const filtrosPreviosLeer = new WeakMap();
    const COLUMNA_OBSERVACIONES = '138f4c472db4a2f9c15b6847158dcfdf-column';
    let motivoPausa = '';
    let restantePausado = null;
    let ultimoEstado = '';
    let destruido = false;
    let cambiosVisuales = true;
    let ultimaRevisionVisual = 0;
    const eventos = new AbortController();

    const ICONO_REFRESH_SVG = `
        <svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor" style="display: block; margin-right: 4px; flex-shrink: 0;">
            <path d="M8 3a5 5 0 1 0 4.546 2.914.5.5 0 0 1 .908-.417A6 6 0 1 1 8 2v1z"/>
            <path d="M8 4.466V.534a.25.25 0 0 1 .41-.192l2.36 1.966c.12.1.12.284 0 .384L8.41 4.658A.25.25 0 0 1 8 4.466z"/>
        </svg>
    `;

    // =========================================================================
    // 3. ESTILOS CSS CENTRALIZADOS (UI DEL SCRIPT + AJUSTES VISUALES TABLA)
    // Conserva íntegramente la geometría, anchos y temas nativos de SAP C4C
    // =========================================================================
    function asegurarEstilosCentralizados() {
        // Purgar cualquier estilo residual de versiones o pruebas anteriores
        const testStyle = document.getElementById('test-nivel-style');
        if (testStyle) testStyle.remove();

        let style = document.getElementById('c4c-extension-style');
        if (!style) {
            style = document.createElement('style');
            style.id = 'c4c-extension-style';
            (document.head || document.documentElement).appendChild(style);
        }

        if (style.dataset.version !== SCRIPT_VERSION) {
            style.dataset.version = SCRIPT_VERSION;
            style.textContent = `
                /* -------------------------------------------------------------
                 * 1. CONTENEDOR Y CONTROLES DEL WIDGET (BARRA DE HERRAMIENTAS)
                 * ------------------------------------------------------------- */
                #c4c-toolbar-mas-container {
                    display: inline-flex !important;
                    align-items: center !important;
                    justify-content: flex-start !important;
                    vertical-align: middle !important;
                    user-select: none !important;
                    position: relative !important;
                    margin: 0 0 0 auto !important;
                    flex-shrink: 0 !important;
                    padding: 0 !important;
                    height: 32px !important;
                    box-sizing: border-box !important;
                    gap: 4px !important;
                }

                /* En monitores muy anchos, evita que la barra nativa se estire
                 * indefinidamente y desplace sus acciones demasiado hacia la izquierda. */
                @media (min-width: 1800px) {
                    .sapClientMALPToolbarRow {
                        max-width: 640px !important;
                    }
                }

                .c4c-widget-btn {
                    cursor: pointer !important;
                    padding: 0 !important;
                    margin: 0 2px !important;
                    border: none !important;
                    background: transparent !important;
                    outline: none !important;
                    vertical-align: middle !important;
                    display: inline-flex !important;
                    align-items: center !important;
                    justify-content: center !important;
                    height: 32px !important;
                    box-sizing: border-box !important;
                }

                /* Botón del reloj temporizador (anchura automática horizontal para icono + texto) */
                #c4c-timer-btn {
                    width: auto !important;
                    min-width: 74px !important;
                    height: 32px !important;
                    display: inline-flex !important;
                    align-items: center !important;
                    justify-content: center !important;
                    vertical-align: middle !important;
                    box-sizing: border-box !important;
                }

                #c4c-timer-btn .c4c-widget-inner {
                    width: auto !important;
                    min-width: 74px !important;
                    height: 28px !important;
                    flex-direction: row !important;
                    white-space: nowrap !important;
                    padding: 0 8px !important;
                    box-sizing: border-box !important;
                }

                .c4c-widget-inner {
                    height: 28px !important;
                    min-height: 28px !important;
                    max-height: 28px !important;
                    line-height: 26px !important;
                    border-radius: 4px !important;
                    display: inline-flex !important;
                    align-items: center !important;
                    justify-content: center !important;
                    box-sizing: border-box !important;
                    border: 1px solid #bfbfbf !important;
                    background-color: #ffffff !important;
                    color: #346187 !important;
                    font-variant-numeric: tabular-nums !important;
                    white-space: nowrap !important;
                    font-family: inherit !important;
                    font-size: 11px !important;
                    font-weight: 600 !important;
                    font-style: normal !important;
                    letter-spacing: normal !important;
                }

                .c4c-widget-inner bdi {
                    font: inherit !important;
                    line-height: 1 !important;
                }

                .c4c-widget-btn:hover .c4c-widget-inner {
                    background-color: #f2f2f2 !important;
                }

                #c4c-timer-num {
                    display: inline-block !important;
                    vertical-align: middle !important;
                    font-size: 11px !important;
                    font-weight: 600 !important;
                    white-space: nowrap !important;
                    margin-left: 2px !important;
                }

                #c4c-mas-select-wrapper {
                    display: inline-flex !important;
                    align-items: center !important;
                    justify-content: center !important;
                    height: 32px !important;
                    margin: 0 2px !important;
                    padding: 0 !important;
                    vertical-align: middle !important;
                    box-sizing: border-box !important;
                }

                .c4c-widget-select {
                    cursor: pointer !important;
                    height: 28px !important;
                    min-height: 28px !important;
                    max-height: 28px !important;
                    line-height: 26px !important;
                    border-radius: 4px !important;
                    padding: 0 6px !important;
                    font-size: 11px !important;
                    font-family: inherit !important;
                    font-weight: 600 !important;
                    font-style: normal !important;
                    letter-spacing: normal !important;
                    outline: none !important;
                    box-sizing: border-box !important;
                    display: inline-flex !important;
                    align-items: center !important;
                    justify-content: center !important;
                    background-color: #ffffff !important;
                    color: #346187 !important;
                    border: 1px solid #bfbfbf !important;
                }

                #c4c-mas-btn-pause {
                    width: 34px !important;
                    height: 32px !important;
                    display: inline-flex !important;
                    align-items: center !important;
                    justify-content: center !important;
                    box-sizing: border-box !important;
                }

                #c4c-mas-btn-pause .c4c-widget-inner {
                    width: 32px !important;
                    min-width: 32px !important;
                    max-width: 32px !important;
                    height: 28px !important;
                    padding: 0 !important;
                    box-sizing: border-box !important;
                }

                #c4c-leer-btn .c4c-widget-inner {
                    min-width: 62px !important;
                    padding: 0 8px !important;
                    gap: 4px !important;
                    font-weight: 600 !important;
                }
                #c4c-leer-btn[aria-pressed="true"] .c4c-widget-inner {
                    background-color: #346187 !important;
                    border-color: #346187 !important;
                    color: #ffffff !important;
                }
                #c4c-leer-btn[aria-pressed="true"] .c4c-widget-inner::before {
                    content: '✓';
                }
                .c4c-widget-btn:focus-visible .c4c-widget-inner {
                    outline: 2px solid #346187 !important;
                    outline-offset: 2px !important;
                }
                .c4c-widget-btn:disabled { cursor: default !important; opacity: .6; }

                /* -------------------------------------------------------------
                 * 2. BADGES DE PRIORIDAD (.box-text / [class*="boxcolor-"])
                 * Anchura unificada de 78px conservando colores nativos
                 * ------------------------------------------------------------- */
                .box-text,
                [class*="boxcolor-"] {
                    display: inline-flex !important;
                    align-items: center !important;
                    justify-content: center !important;
                    width: 78px !important;
                    min-width: 78px !important;
                    max-width: 78px !important;
                    text-align: center !important;
                    box-sizing: border-box !important;
                }

                .sapClientBaseControlsCoreOberonComposite:has(> .box-text),
                .sapClientBaseControlsCoreOberonComposite:has(> [class*="boxcolor-"]) {
                    display: flex !important;
                    justify-content: center !important;
                    padding: 0 !important;
                }

                /* -------------------------------------------------------------
                 * 3. COLUMNA NIVEL (Processing priority -> Nivel)
                 * Ancho compacto aplicado solo a esta columna y sus celdas vinculadas
                 * ------------------------------------------------------------- */
                th.c4c-col-nivel,
                td.c4c-col-nivel {
                    width: 52px !important;
                    min-width: 52px !important;
                    max-width: 52px !important;
                    padding-left: 4px !important;
                    padding-right: 4px !important;
                    box-sizing: border-box !important;
                    overflow: hidden !important;
                }

                /* La cabecera conserva el mismo margen interior que las demás;
                 * el padding de las celdas se mantiene para centrar P1/P2/P3. */
                th.c4c-col-nivel {
                    padding-left: 0 !important;
                    padding-right: 0 !important;
                }

                th.c4c-col-nivel {
                    text-align: left !important;
                }

                th.c4c-col-nivel .sapMLabel,
                th.c4c-col-nivel bdi {
                    text-align: left !important;
                }

                td.c4c-col-nivel {
                    text-align: center !important;
                }

                td.c4c-col-nivel .sapClientBaseControlsCoreOberonComposite {
                    width: 100% !important;
                    min-width: 0 !important;
                    max-width: 100% !important;
                    box-sizing: border-box !important;
                    justify-content: center !important;
                }

                td.c4c-col-nivel .sapMText {
                    width: 100% !important;
                    min-width: 0 !important;
                    max-width: 100% !important;
                    text-align: center !important;
                }
            `;
        }
    }

    // =========================================================================
    // 4. DETECCIÓN Y AJUSTES VISUALES DE TABLA (NIVEL Y BADGES)
    // =========================================================================

    /**
     * Localiza la columna "Processing priority" por su identidad real en el DOM de SAP
     * (UUID estable data-column-id="48c36193756d68d0ebfe9bd069f6572e-column")
     * Renombra el texto visible a "Nivel" y aplica centrado visual sin tocar anchos ni layout.
     */
    function normalizarColumnaNivel() {
        const root = document.getElementById('mainShell-container-canvas') || document.body;
        if (!root) return;
        const cabeceras = Array.from(root.querySelectorAll('th')).filter(th => {
            const identidad = (th.getAttribute('data-column-id') || '') + (th.getAttribute('data-sap-automation-id') || '');
            const texto = th.textContent.trim().toLowerCase();
            return identidad.includes('48c36193756d68d0ebfe9bd069f6572e') ||
                ['nivel', 'processing priority', 'prioridad de procesamiento'].includes(texto);
        });
        const ids = new Set(cabeceras.map(th => th.id).filter(Boolean));
        for (const th of cabeceras) {
            // No reemplazar el TH completo: contiene controles nativos de ordenación.
            // SAP suele envolver el texto en un <bdi> dentro de .sapMLabel.
            // Cambiar solo el nodo de texto conserva los controles de redimensionado.
            const etiqueta = th.querySelector('bdi') || th.querySelector('.sapMText, .sapMLabel');
            if (etiqueta && etiqueta.textContent.trim() !== 'Nivel') {
                etiqueta.textContent = 'Nivel';
            }
            if (!th.classList.contains('c4c-col-nivel')) th.classList.add('c4c-col-nivel');
        }
        const cabecerasSet = new Set(cabeceras);
        root.querySelectorAll('th.c4c-col-nivel').forEach(th => {
            if (!cabecerasSet.has(th)) th.classList.remove('c4c-col-nivel');
        });
        root.querySelectorAll('td[headers], td[data-sap-ui-column], td.c4c-col-nivel').forEach(td => {
            const pertenece = (td.getAttribute('headers') || '').split(/\s+/).some(id => ids.has(id)) ||
                ids.has(td.getAttribute('data-sap-ui-column'));
            if (td.classList.contains('c4c-col-nivel') !== pertenece) td.classList.toggle('c4c-col-nivel', pertenece);
        });
    }

    // =========================================================================
    // 5. LOCALIZACIÓN DE ELEMENTOS DEL DOM DE SAP C4C (TOOLBARS Y ACCIONES)
    // =========================================================================

    function esVisible(el) {
        return !!el?.isConnected && !!el.getClientRects().length &&
            !el.closest('[hidden], [aria-hidden="true"]') &&
            getComputedStyle(el).visibility !== 'hidden';
    }

    function habilitado(el) {
        return esVisible(el) && !el.disabled && !el.closest('[aria-disabled="true"], .sapMBtnDisabled');
    }

    function obtenerBarraLista() {
        return Array.from(document.querySelectorAll('.sapClientMALPToolbarRow, #mainShell-container-canvas .sapClientMALPToolbar')).find(esVisible) || null;
    }

    function obtenerBarraHerramientas() {
        return Array.from(document.querySelectorAll('.sapClientMODHRightIcons [role="toolbar"], .sapClientMODHeader .sapMTB')).find(esVisible) || obtenerBarraLista();
    }

    function obtenerBotonActualizar(root) {
        if (!root) return null;
        return Array.from(root.querySelectorAll('button, [role="button"], [role="menuitem"]')).find(b => {
            if (b.closest('#c4c-toolbar-mas-container') || !habilitado(b)) return false;
            const texto = (b.textContent || '').trim().toLowerCase();
            const identidad = [texto, b.title, b.getAttribute('aria-label')].join(' ').toLowerCase();
            // Examinar OWS ANTES de normalizar y aceptar solo nombres exactos.
            return !identidad.includes('ows') && /^(actualizar|refresh)$/.test(texto);
        }) || null;
    }

    const SELECTOR_MENU = '.sapMPopover, .sapMActionSheet, [role="menu"]';
    function menusVisibles() {
        return Array.from(document.querySelectorAll(SELECTOR_MENU)).filter(esVisible);
    }

    function estaEnVistaDetalleTicket() {
        return Array.from(document.querySelectorAll('.sapClientMOD, .sapClientMODHeader, .sapClientMODFacetContentObjectHeader, .sapClientExpandEmbedPaneHeaderToolbarClass')).some(esVisible);
    }

    function sapOcupado() {
        return Array.from(document.querySelectorAll('[aria-busy="true"], .sapUiLocalBusyIndicator, .sapUiBusy')).some(esVisible);
    }

    function motivoBloqueo(permitirMenu = false, campoPermitido = null) {
        if (estaEnVistaDetalleTicket()) return 'Ticket abierto';
        if (!obtenerBarraLista()) return 'Sin lista';
        const activo = document.activeElement;
        if (activo && activo !== campoPermitido && !activo.closest('#c4c-toolbar-mas-container') &&
            (['INPUT', 'TEXTAREA', 'SELECT'].includes(activo.tagName) || activo.isContentEditable)) return 'Edición';
        if (Array.from(document.querySelectorAll('.sapMDialog, .sapMMessageBox, [role="dialog"]'))
            .some(el => esVisible(el) && !(permitirMenu && el.matches(SELECTOR_MENU)))) return 'Diálogo abierto';
        if (!permitirMenu && menusVisibles().length) return 'Menú abierto';
        if (sapOcupado()) return 'SAP ocupado';
        return '';
    }

    function reiniciarCuenta() {
        proximoRefresco = Date.now() + intervaloSegundos * 1000;
        if (restantePausado !== null) restantePausado = intervaloSegundos * 1000;
    }

    function sincronizarPausa() {
        motivoPausa = motivoBloqueo();
        const pausado = !autoRefreshActivo || !!motivoPausa;
        if (pausado && restantePausado === null) restantePausado = Math.max(0, proximoRefresco - Date.now());
        if (!pausado && restantePausado !== null) {
            proximoRefresco = Date.now() + restantePausado;
            restantePausado = null;
        }
    }

    function dispararClickNativo(elemento) {
        if (!habilitado(elemento)) return;
        // UI5 necesita la secuencia de ratón; emitir un solo click sobre el botón.
        const rect = elemento.getBoundingClientRect();
        for (const tipo of ['mousedown', 'mouseup', 'click']) {
            elemento.dispatchEvent(new MouseEvent(tipo, {
                bubbles: true, cancelable: true, view: window, button: 0,
                buttons: tipo === 'mousedown' ? 1 : 0,
                clientX: rect.x + rect.width / 2, clientY: rect.y + rect.height / 2
            }));
        }
    }

    const esperar = ms => new Promise(resolve => setTimeout(resolve, ms));

    async function ejecutarRefresco() {
        if (destruido || refrescoEnCurso || filtroEnCurso || motivoBloqueo()) return;
        refrescoEnCurso = true;
        ultimoEstado = '';
        let menuPropio = null;
        let botonMenu = null;
        try {
            const toolbar = obtenerBarraLista();
            const rutaInicial = location.hash;
            let boton = obtenerBotonActualizar(toolbar);
            if (!boton) {
                botonMenu = Array.from(toolbar.querySelectorAll('button')).find(b => habilitado(b) &&
                    (b.matches('.sapMClientNewUIQVOverflowButton, [id*="actionbuttonmenu"]') ||
                     /^(más|mas|more|moreactions|actions)$/i.test(b.textContent.trim())));
                if (!botonMenu) throw new Error('No se encuentra el menú de acciones.');
                const previos = new Set(menusVisibles());
                dispararClickNativo(botonMenu);
                const limiteMenu = Date.now() + 2000;
                do {
                    if (destruido || location.hash !== rutaInicial || estaEnVistaDetalleTicket()) return;
                    menuPropio = menusVisibles().find(menu => !previos.has(menu)) || null;
                    boton = obtenerBotonActualizar(menuPropio);
                    if (boton) break;
                    await esperar(100);
                } while (Date.now() < limiteMenu);
            }
            if (!boton) throw new Error('No se encuentra una acción Refresh/Actualizar válida.');
            // Volver a comprobar tras esperar al menú; no actuar si el usuario ha navegado.
            if (destruido || location.hash !== rutaInicial || motivoBloqueo(true)) return;
            dispararClickNativo(boton);
            // Ventana mínima para que SAP anuncie carga; después respetar su estado ocupado.
            const inicio = Date.now();
            do {
                await esperar(100);
                if (destruido) return;
                if (Date.now() - inicio >= 30000) throw new Error('SAP continúa ocupado. Autorrefresco pausado.');
            } while (Date.now() - inicio < 1200 || sapOcupado());
            ultimoEstado = 'Actualización solicitada';
        } catch (error) {
            ultimoEstado = error.message || 'No se pudo actualizar';
            autoRefreshActivo = false;
            console.warn('[C4C Auto-refresh]', ultimoEstado);
        } finally {
            // Cerrar únicamente el menú que abrió esta operación. Nunca guardar ni cancelar tickets.
            if (!destruido && esVisible(menuPropio) && esVisible(botonMenu)) {
                botonMenu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true }));
            }
            refrescoEnCurso = false;
            reiniciarCuenta();
            if (!destruido) {
                sincronizarPausa();
                actualizarTemporizador();
            }
        }
    }

    // Filtro de búsqueda exclusivamente; nunca modifica Observaciones de un ticket.
    function obtenerColumnaObservaciones() {
        const toolbar = obtenerBarraLista();
        const scope = toolbar?.closest('.sapClientMALP') || document.getElementById('mainShell-container-canvas') || document.body;
        if (!toolbar || !scope || estaEnVistaDetalleTicket()) return null;
        const cabecera = Array.from(scope.querySelectorAll('th[data-column-id="' + COLUMNA_OBSERVACIONES + '"]')).find(esVisible);
        const columna = cabecera && window.sap?.ui?.getCore?.().byId(cabecera.id);
        if (!columna || typeof columna.getFilterValue !== 'function' || typeof columna.getFiltered !== 'function') return null;
        return { cabecera, columna };
    }

    function esFiltroLeer(columna) {
        return !!columna?.getFiltered() && String(columna.getFilterValue() || '').trim().toUpperCase() === 'LEER';
    }

    function actualizarBotonLeer() {
        const boton = document.getElementById('c4c-leer-btn');
        if (!boton) return;
        const contexto = obtenerColumnaObservaciones();
        const activo = esFiltroLeer(contexto?.columna);
        if (contexto && !activo) filtrosPreviosLeer.delete(contexto.columna);
        const pressed = String(activo);
        if (boton.getAttribute('aria-pressed') !== pressed) boton.setAttribute('aria-pressed', pressed);
        const disabled = filtroEnCurso || refrescoEnCurso || !!motivoPausa || !contexto;
        if (boton.disabled !== disabled) boton.disabled = disabled;
        const titulo = errorLeer || (filtroEnCurso ? 'Aplicando filtro…' : !contexto ? 'Columna Observaciones Planificador no disponible' :
            activo ? 'Quitar LEER y restaurar el filtro anterior de Observaciones Planificador' :
            'Filtrar LEER en Observaciones Planificador');
        if (boton.title !== titulo) boton.title = titulo;
    }

    async function alternarFiltroLeer() {
        if (destruido || filtroEnCurso || refrescoEnCurso || motivoBloqueo()) return;
        const contexto = obtenerColumnaObservaciones();
        if (!contexto) return;
        const { cabecera, columna } = contexto;
        const activo = esFiltroLeer(columna);
        const anterior = String(columna.getFilterValue() || '');
        const destino = activo ? (filtrosPreviosLeer.get(columna) ?? '') : 'LEER';
        const ruta = location.hash;
        let menu = null;
        filtroEnCurso = true;
        errorLeer = '';
        actualizarBotonLeer();
        try {
            const menusAntes = new Set(menusVisibles());
            dispararClickNativo(cabecera);
            const limite = Date.now() + 2000;
            let campo = null;
            let item = null;
            do {
                if (destruido || location.hash !== ruta || estaEnVistaDetalleTicket()) return;
                const nuevoMenu = menusVisibles().find(el => !menusAntes.has(el));
                campo = nuevoMenu && Array.from(nuevoMenu.querySelectorAll('input')).find(habilitado);
                item = campo && window.sap?.ui?.getCore?.().byId(campo.closest('[data-sap-ui]')?.id);
                if (item?.getMetadata?.().getName() === 'sap.ui.unified.MenuTextFieldItem' &&
                    typeof item.setValue === 'function' && typeof item.fireSelect === 'function') {
                    menu = item.getParent();
                    break;
                }
                item = null;
                await esperar(100);
            } while (Date.now() < limite);
            if (!item) throw new Error('No se pudo abrir el filtro de Observaciones Planificador.');
            if (destruido || location.hash !== ruta || motivoBloqueo(true, campo) ||
                obtenerColumnaObservaciones()?.columna !== columna) return;
            // No sobrescribir si el usuario cambió el filtro mientras se abría el menú.
            if (String(columna.getFilterValue() || '') !== anterior || String(item.getValue() || '') !== anterior) {
                throw new Error('El filtro ha cambiado; vuelve a pulsar LEER.');
            }
            // Evento nativo del menú de columna: equivale a introducir el filtro y pulsar Intro.
            item.setValue(destino);
            item.fireSelect();
            menu.close();
            if (String(columna.getFilterValue() || '') !== destino) throw new Error('SAP no confirmó el valor del filtro.');
            if (activo) filtrosPreviosLeer.delete(columna);
            else filtrosPreviosLeer.set(columna, anterior);
            const inicio = Date.now();
            do {
                await esperar(100);
                if (destruido) return;
                if (Date.now() - inicio >= 30000) throw new Error('SAP continúa ocupado tras aplicar el filtro.');
            } while (Date.now() - inicio < 1200 || sapOcupado());
        } catch (error) {
            errorLeer = error.message || 'No se pudo aplicar LEER.';
            console.warn('[C4C LEER]', errorLeer);
        } finally {
            if (!destruido) menu?.close?.();
            filtroEnCurso = false;
            if (!destruido) {
                reiniciarCuenta();
                sincronizarPausa();
                actualizarTemporizador();
            }
        }
    }

    // =========================================================================
    // 7. COMPONENTE DE INTERFAZ (WIDGET DE CONTROL NATIVO)
    // =========================================================================

    function integrarWidget() {
        const toolbar = obtenerBarraHerramientas();
        if (!toolbar) return;

        let contenedor = document.getElementById('c4c-toolbar-mas-container');

        if (contenedor && toolbar.contains(contenedor)) {
            if (toolbar.lastElementChild !== contenedor) toolbar.appendChild(contenedor);
            return;
        }

        // Eliminar posibles instancias huérfanas
        document.querySelectorAll('#c4c-toolbar-mas-container').forEach(el => el.remove());

        contenedor = document.createElement('div');
        contenedor.id = 'c4c-toolbar-mas-container';

        contenedor.innerHTML = `
            <button type="button" id="c4c-leer-btn" class="sapMBtnBase sapMBtn sapMBarChild c4c-widget-btn" aria-pressed="false" title="Filtrar LEER en Observaciones Planificador">
                <span class="sapMBtnInner sapMBtnHoverable sapMBtnDefault c4c-widget-inner"><bdi>LEER</bdi></span>
            </button>
            <!-- Botón Reloj / Forzar Refresco -->
            <button type="button" id="c4c-timer-btn" class="sapMBtnBase sapMBtn sapMBarChild c4c-widget-btn" title="Clic para refrescar ahora">
                <span class="sapMBtnInner sapMBtnHoverable sapMBtnDefault c4c-widget-inner">
                    ${ICONO_REFRESH_SVG}
                    <bdi id="c4c-timer-num">
                        3m 00s
                    </bdi>
                </span>
            </button>

            <!-- Selector de Intervalo (Predeterminado: 3m) -->
            <div id="c4c-mas-select-wrapper">
                <select aria-label="Intervalo de autorrefresco" id="c4c-mas-select" class="c4c-widget-select">
                    <option value="20">20s</option>
                    <option value="30">30s</option>
                    <option value="60">1m</option>
                    <option value="120">2m</option>
                    <option value="180">3m</option>
                    <option value="300">5m</option>
                    <option value="600">10m</option>
                </select>
            </div>

            <!-- Botón Pausa / Reanudar -->
            <button type="button" id="c4c-mas-btn-pause" class="sapMBtnBase sapMBtn width-button-form sapMBarChild c4c-widget-btn" title="Pausar / Reanudar autorefresco">
                <span class="sapMBtnInner sapMBtnHoverable sapMBtnDefault c4c-widget-inner">
                    <bdi id="c4c-pause-icon">⏸</bdi>
                </span>
            </button>

        `;

        // Vinculación de eventos
        const selectEl = contenedor.querySelector('#c4c-mas-select');
        selectEl.value = String(intervaloSegundos);
        selectEl.addEventListener('change', (e) => {
            const val = parseInt(e.target.value, 10);
            if (INTERVALOS_VALIDOS.includes(val)) {
                intervaloSegundos = val;
                try { localStorage.setItem(STORAGE_KEY_INTERVALO, String(intervaloSegundos)); } catch { /* Preferencia solo en memoria. */ }
            } else {
                intervaloSegundos = INTERVALO_DEFAULT;
            }
            reiniciarCuenta();
            sincronizarPausa();
            actualizarTemporizador();
        });

        const btnPause = contenedor.querySelector('#c4c-mas-btn-pause');
        btnPause.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            autoRefreshActivo = !autoRefreshActivo;
            ultimoEstado = '';
            sincronizarPausa();
            actualizarTemporizador();
        });

        contenedor.querySelector('#c4c-leer-btn').addEventListener('click', e => {
            e.preventDefault();
            e.stopPropagation();
            void alternarFiltroLeer();
        });

        const timerBtn = contenedor.querySelector('#c4c-timer-btn');
        if (timerBtn) {
            timerBtn.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                ejecutarRefresco();
            });
        }

        toolbar.appendChild(contenedor);
    }

    function actualizarTemporizador() {
        const timer = document.getElementById('c4c-timer-num');
        const icono = document.getElementById('c4c-pause-icon');
        const pausa = document.getElementById('c4c-mas-btn-pause');
        const segundos = Math.ceil(Math.max(0, restantePausado ?? (proximoRefresco - Date.now())) / 1000);
        const tiempo = segundos >= 60 ? Math.floor(segundos / 60) + 'm ' + String(segundos % 60).padStart(2, '0') + 's' : segundos + 's';
        const texto = refrescoEnCurso ? 'Actualizando…' : !autoRefreshActivo ? 'Pausado' : motivoPausa || tiempo;
        if (timer && timer.textContent !== texto) timer.textContent = texto;
        if (icono && icono.textContent !== (autoRefreshActivo ? '⏸' : '▶')) icono.textContent = autoRefreshActivo ? '⏸' : '▶';
        if (pausa) {
            const titulo = autoRefreshActivo ? 'Pausar autorefresco' : 'Reanudar autorefresco';
            if (pausa.title !== titulo) pausa.title = titulo;
            const pressed = String(!autoRefreshActivo);
            if (pausa.getAttribute('aria-pressed') !== pressed) pausa.setAttribute('aria-pressed', pressed);
        }
        for (const id of ['c4c-timer-btn']) {
            const boton = document.getElementById(id);
            if (!boton) continue;
            const disabled = refrescoEnCurso || filtroEnCurso || !!motivoPausa;
            if (boton.disabled !== disabled) boton.disabled = disabled;
            const titulo = ultimoEstado || motivoPausa || 'Actualizar lista ahora';
            if (boton.title !== titulo) boton.title = titulo;
        }
        actualizarBotonLeer();
    }

    function procesarTick() {
        if (destruido || !document.body) return;
        // La revisión completa se hace por cambios, con respaldo cada 10 segundos.
        if (cambiosVisuales || Date.now() - ultimaRevisionVisual > 10000) {
            cambiosVisuales = false;
            ultimaRevisionVisual = Date.now();
            asegurarEstilosCentralizados();
            integrarWidget();
            normalizarColumnaNivel();
        }
        if (!refrescoEnCurso && !filtroEnCurso) sincronizarPausa();
        actualizarTemporizador();
        if (autoRefreshActivo && !motivoPausa && !refrescoEnCurso && !filtroEnCurso && Date.now() >= proximoRefresco) void ejecutarRefresco();
    }

    const observer = new MutationObserver(records => {
        if (records.some(record => {
            const el = record.target.nodeType === 1 ? record.target : record.target.parentElement;
            return !el?.closest('#c4c-toolbar-mas-container, #c4c-extension-style');
        })) cambiosVisuales = true;
    });
    window.__c4cARObserver = observer;

    function iniciar() {
        if (destruido) return;
        observer.observe(document.body, { childList: true, subtree: true, characterData: true });
        procesarTick();
        // El Worker mejora la regularidad, pero no evita la suspensión del navegador/SO.
        let workerUrl;
        try {
            workerUrl = URL.createObjectURL(new Blob(["setInterval(() => postMessage('tick'), 1000);"], { type: 'application/javascript' }));
            const worker = new Worker(workerUrl);
            window.__c4cARWorker = worker;
            worker.onmessage = procesarTick;
            worker.onerror = () => {
                worker.terminate();
                if (!destruido && !window.__c4cARTimer) window.__c4cARTimer = setInterval(procesarTick, 1000);
            };
        } catch {
            window.__c4cARTimer = setInterval(procesarTick, 1000);
        } finally {
            if (workerUrl) URL.revokeObjectURL(workerUrl);
        }
    }

    window.__c4cARDispose = () => {
        destruido = true;
        eventos.abort();
        observer.disconnect();
        window.__c4cARWorker?.terminate();
        clearInterval(window.__c4cARTimer);
        window.__c4cARWorker = null;
        window.__c4cARTimer = null;
        document.getElementById('c4c-toolbar-mas-container')?.remove();
        document.getElementById('c4c-extension-style')?.remove();
        document.querySelectorAll('.c4c-col-nivel').forEach(el => el.classList.remove('c4c-col-nivel'));
        delete window.__c4cARInstance;
        delete window.__c4cARDispose;
    };
    document.addEventListener('visibilitychange', procesarTick, { signal: eventos.signal });
    document.addEventListener('focusin', () => { if (!refrescoEnCurso && !filtroEnCurso) { sincronizarPausa(); actualizarTemporizador(); } }, { signal: eventos.signal });
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar, { once: true, signal: eventos.signal });
    else iniciar();



})();
