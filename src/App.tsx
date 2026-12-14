import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react"
import type { Session } from "@supabase/supabase-js"
import { PANTALLA_UPLOAD, type DocumentoUpload } from "./utils/catalogoUpload"

import { supabase } from "./lib/supabase"

import Layout from "./components/layout/Layout"
import LogoCibuspan from "./components/LogoCibuspan"
import Login from "./pages/Login"
import type { VistaRolesPago } from "./pages/RolesPago"
import type { ResultadoCargaNomina } from "./repositories/nominaRepository"
import { obtenerAccesoActual, type PerfilAplicacion } from "./services/usuarioService"
import {
  PANTALLA_ANTICIPAR_COMPRAS, PANTALLA_FACTURAS_COMPRAS, PANTALLA_FACTURAS_SRI,
  PANTALLA_MENU_COMPRAS, PANTALLA_NO_DEDUCIBLES, PANTALLA_NOTAS_VENTA, puedeAbrirPantalla,
  PANTALLA_CUENTAS_POR_PAGAR, PANTALLA_MENU_FINANZAS, PANTALLA_PAGOS_ANTERIOR, PANTALLA_PAGOS_SEMANALES,
  PANTALLA_ANTICIPOS, PANTALLA_RETENCIONES, PANTALLA_RETENCIONES_COMPRAS,
  PANTALLA_REPORTES_FINANZAS,
  PANTALLA_PRESTAMOS, PANTALLA_IMPUESTOS, PANTALLA_CXC, PANTALLA_COBROS,
  PANTALLA_MENU_COMERCIAL, PANTALLA_MENU_INVENTARIO, PANTALLA_STOCK_BODEGA_PT, PANTALLA_PRODUCCION_MICROS,
} from "./utils/permisosAplicacion"

// V12.11: cada módulo se descarga solo cuando el usuario lo abre.
// Esto reduce mucho el JavaScript inicial de la app y evita cargar importadores,
// PDF/Excel y pantallas pesadas que no se están usando.
const DashboardV2 = lazy(() => import("./pages/DashboardV2"))
const Upload = lazy(() => import("./pages/Upload"))
const ComprasSri = lazy(() => import("./pages/ComprasSri"))
const ComprasResumen = lazy(() => import("./pages/ComprasResumen"))
const FinanzasResumen = lazy(() => import("./pages/FinanzasResumen"))
const FlujoCaja = lazy(() => import("./pages/FlujoCaja"))
const ReportesFinanzas = lazy(() => import("./pages/ReportesFinanzas"))
const CobrosConciliacion = lazy(() => import("./pages/CobrosConciliacion"))
const Impuestos = lazy(() => import("./pages/Impuestos"))
const Prestamos = lazy(() => import("./pages/Prestamos"))
const ProduccionResumen = lazy(() => import("./pages/ProduccionResumen"))
const ProduccionMicros = lazy(() => import("./pages/ProduccionMicros"))
const ComercialMenu = lazy(() => import("./pages/ComercialMenu"))
const InventarioDespachosMenu = lazy(() => import("./pages/InventarioDespachosMenu"))
const StockBodegaPT = lazy(() => import("./pages/StockBodegaPT"))
const FinanzasPagosCompras = lazy(() => import("./pages/FinanzasPagosCompras"))
const Anticipos = lazy(() => import("./pages/Anticipos"))
const RetencionesCompras = lazy(() => import("./pages/RetencionesCompras"))
const ReglasRetenciones = lazy(() => import("./pages/ReglasRetenciones"))
const ComprasAnticipar = lazy(() => import("./pages/ComprasAnticipar"))
const ComprasDocumentos = lazy(() => import("./pages/ComprasDocumentos"))
const PedidosV2 = lazy(() => import("./pages/PedidosV2"))
const InventarioV2 = lazy(() => import("./pages/InventarioV2"))
const KardexInventario = lazy(() => import("./pages/KardexInventario"))
const ProduccionV2 = lazy(() => import("./pages/ProduccionV2"))
const DespachosV2 = lazy(() => import("./pages/DespachosV2"))
const HistorialDespachos = lazy(() => import("./pages/HistorialDespachos"))
const Devoluciones = lazy(() => import("./pages/Devoluciones"))
const Reportes = lazy(() => import("./pages/Reportes"))
const Documentos = lazy(() => import("./pages/Documentos"))
const AnexoSupermaxi = lazy(() => import("./pages/AnexoSupermaxi"))
const ImprimirAnexoSupermaxi = lazy(() => import("./pages/ImprimirAnexoSupermaxi"))
const Administracion = lazy(() => import("./pages/Administracion"))
const HojaProduccion = lazy(() => import("./pages/HojaProduccion"))
const HojaDespacho = lazy(() => import("./pages/HojaDespacho"))
const EtiquetadoSemielaborados = lazy(() => import("./pages/EtiquetadoSemielaborados"))
const MateriasPrimas = lazy(() => import("./pages/MateriasPrimas"))
const Formulas = lazy(() => import("./pages/Formulas"))
const ComercialClientes = lazy(() => import("./pages/ComercialClientes"))
const CostosIndirectos = lazy(() => import("./pages/CostosIndirectos"))
const RentabilidadComercial = lazy(() => import("./pages/RentabilidadComercial"))
const VentasClienteSku = lazy(() => import("./pages/VentasClienteSku"))
const PagosGastos = lazy(() => import("./pages/PagosGastos"))
const RolesPago = lazy(() => import("./pages/RolesPago"))
const ReporteDevoluciones = lazy(() => import("./pages/ReporteDevoluciones"))
const DescuentosPromociones = lazy(() => import("./pages/DescuentosPromociones"))
const ReporteRentabilidadSku = lazy(() => import("./pages/ReporteRentabilidadSku"))
const PanoramaSku = lazy(() => import("./pages/PanoramaSku"))
const SimuladorRentabilidad = lazy(() => import("./pages/SimuladorRentabilidad"))
const UsuariosPermisos = lazy(() => import("./pages/UsuariosPermisos"))
const ClasificacionGastos = lazy(() => import("./pages/ClasificacionGastos"))
const ImportacionContable = lazy(() => import("./pages/ImportacionContable"))
const KpiKam = lazy(() => import("./pages/KpiKam"))
const VisitasRotacion = lazy(() => import("./pages/VisitasRotacion"))
const DashboardVisitasRotacion = lazy(() => import("./components/kpiKam/DashboardVisitasRotacion"))
const VisitasDiarias = lazy(() => import("./pages/VisitasDiarias"))
const RevisionDatosVisitas = lazy(() => import("./pages/RevisionDatosVisitas"))
const SupervisionVisitas = lazy(() => import("./pages/SupervisionVisitas"))
const CampoComercialMovil = lazy(() => import("./pages/CampoComercialMovil"))

const CLAVE_PANTALLA_ACTIVA = "cibuspan-one:pantalla-activa:v1"

function obtenerPantallaGuardada() {
  try {
    return window.localStorage.getItem(CLAVE_PANTALLA_ACTIVA) || "Dashboard"
  } catch {
    return "Dashboard"
  }
}

function PantallaEnConstruccion({
  titulo,
  detalle,
}: {
  titulo: string
  detalle?: string
}) {
  return (
    <section
      style={{
        padding: "28px",
        maxWidth: "1180px",
        margin: "0 auto",
      }}
    >
      <div
        style={{
          border: "1px solid #eadfd8",
          borderRadius: "16px",
          background: "white",
          padding: "24px",
          boxShadow: "0 8px 28px rgba(73, 45, 35, 0.06)",
        }}
      >
        <p
          style={{
            margin: "0 0 6px",
            color: "#006c65",
            fontSize: "12px",
            fontWeight: 800,
            textTransform: "uppercase",
            letterSpacing: ".04em",
          }}
        >
          CIBUSPAN ONE · Navegación V2
        </p>
        <h1 style={{ margin: "0 0 10px", color: "#051142" }}>{titulo}</h1>
        <p style={{ margin: 0, color: "#6b625f", lineHeight: 1.55 }}>
          {detalle ??
            "La ubicación ya quedó creada dentro de la nueva arquitectura. La función se integrará en las siguientes fases sin afectar los módulos actuales."}
        </p>
      </div>
    </section>
  )
}

function App() {
  const [sesion, setSesion] = useState<Session | null>(null)
  const [cargandoSesion, setCargandoSesion] = useState(true)
  const [perfil, setPerfil] = useState<PerfilAplicacion | null>(null)
  const [pantallasPermitidas, setPantallasPermitidas] = useState<string[]>([])
  const [pantallasDenegadas, setPantallasDenegadas] = useState<string[]>([])
  const [errorAcceso, setErrorAcceso] = useState("")
  const [cargandoPerfil, setCargandoPerfil] = useState(true)
  const [pantalla, setPantalla] = useState(obtenerPantallaGuardada)
  const [semanaPagosAnticipos, setSemanaPagosAnticipos] = useState<string>()
  const [cargaNomina, setCargaNomina] = useState<ResultadoCargaNomina>()
  useEffect(() => { if (pantalla !== PANTALLA_CUENTAS_POR_PAGAR) setCargaNomina(undefined) }, [pantalla])
  const [revisionDevolucionId,setRevisionDevolucionId] = useState('')
  useEffect(()=>{if(pantalla!=='Comercial · Devoluciones' && pantalla!=='Devoluciones')setRevisionDevolucionId('')},[pantalla])
  const [entradaUpload, setEntradaUpload] = useState<DocumentoUpload | null>(null)
  useEffect(() => { if (entradaUpload && pantalla !== entradaUpload.ruta) setEntradaUpload(null) }, [pantalla, entradaUpload])
  const [vistaRolesPago, setVistaRolesPago] = useState<VistaRolesPago>("MENU")
  const enRolesPago = pantalla === "Roles de pago" || pantalla === "Pagos y Finanzas · Roles de pago"

  useEffect(() => {
    setVistaRolesPago(entradaUpload?.id === "roles" ? "IMPORTAR" : "MENU")
  }, [pantalla])
  const usuarioConPerfilRef = useRef<string | null>(null)
  const puedeAcceder = useCallback((destino: string) => !!perfil?.activo &&
    puedeAbrirPantalla(destino, perfil.rol, pantallasPermitidas, pantallasDenegadas),
    [perfil, pantallasPermitidas, pantallasDenegadas])

  useEffect(() => {
    if (!cargandoPerfil && perfil?.activo && !puedeAcceder(pantalla)) {
      const primera = pantallasPermitidas.find((destino) => puedeAcceder(destino))
      if (primera) setPantalla(primera)
    }
  }, [cargandoPerfil, perfil, puedeAcceder, pantalla, pantallasPermitidas])

  const parametros = new URLSearchParams(window.location.search)
  const modo = parametros.get("modo")

  useEffect(() => {
    try {
      window.localStorage.setItem(CLAVE_PANTALLA_ACTIVA, pantalla)
    } catch {
      // La navegación sigue funcionando aunque el navegador bloquee el almacenamiento.
    }
  }, [pantalla])

  useEffect(() => {
    async function revisarSesion() {
      const {
        data: { session },
      } = await supabase.auth.getSession()

      setSesion(session)
      if (session?.user.id) {
        try {
          const acceso = await obtenerAccesoActual(session.user.id)
          setPerfil(acceso.perfil)
          setPantallasPermitidas(acceso.pantallasPermitidas)
          setPantallasDenegadas(acceso.pantallasDenegadas)
          setErrorAcceso("")
          usuarioConPerfilRef.current = session.user.id
        } catch (err) {
          setPerfil(null)
          setPantallasPermitidas([])
          setPantallasDenegadas([])
          setErrorAcceso(err instanceof Error ? err.message : "No se pudo verificar el acceso.")
          usuarioConPerfilRef.current = session.user.id
        }
      }
      setCargandoPerfil(false)
      setCargandoSesion(false)
    }

    revisarSesion()

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_evento, session) => {
      setSesion(session)
      if (!session) {
        setPerfil(null)
        setPantallasPermitidas([])
        setPantallasDenegadas([])
        setErrorAcceso("")
        usuarioConPerfilRef.current = null
        setCargandoPerfil(false)
      } else if (usuarioConPerfilRef.current === session.user.id) {
        // Al volver a la pestaña Supabase puede renovar el token. No hay que
        // desmontar la pantalla ni perder el formulario por esa renovación.
        setCargandoPerfil(false)
      } else {
        setCargandoPerfil(true)
        window.setTimeout(() => {
          void obtenerAccesoActual(session.user.id)
            .then((acceso) => {
              setPerfil(acceso.perfil)
              setPantallasPermitidas(acceso.pantallasPermitidas)
              setPantallasDenegadas(acceso.pantallasDenegadas)
              setErrorAcceso("")
              usuarioConPerfilRef.current = session.user.id
            })
            .catch((err) => {
              setPerfil(null)
              setPantallasPermitidas([])
              setPantallasDenegadas([])
              setErrorAcceso(err instanceof Error ? err.message : "No se pudo verificar el acceso.")
              usuarioConPerfilRef.current = session.user.id
            })
            .finally(() => setCargandoPerfil(false))
        }, 0)
      }
      setCargandoSesion(false)
    })

    return () => {
      subscription.unsubscribe()
    }
  }, [])

  useEffect(() => {
    const userId = sesion?.user.id
    if (!userId) return
    let vigente = true
    let consultando = false
    async function refrescarAcceso() {
      if (consultando || document.visibilityState === "hidden") return
      consultando = true
      try {
        const acceso = await obtenerAccesoActual(userId!)
        if (!vigente) return
        setPerfil(acceso.perfil)
        setPantallasPermitidas(acceso.pantallasPermitidas)
        setPantallasDenegadas(acceso.pantallasDenegadas)
        setErrorAcceso("")
      } catch (err) {
        if (vigente) setErrorAcceso(err instanceof Error ? err.message : "No se pudo actualizar el acceso.")
      } finally { consultando = false }
    }
    const refrescar = () => { void refrescarAcceso() }
    window.addEventListener("focus", refrescar)
    window.addEventListener("cibuspan:acceso-actualizado", refrescar)
    document.addEventListener("visibilitychange", refrescar)
    const intervalo = window.setInterval(refrescar, 30000)
    return () => {
      vigente = false
      window.clearInterval(intervalo)
      window.removeEventListener("focus", refrescar)
      window.removeEventListener("cibuspan:acceso-actualizado", refrescar)
      document.removeEventListener("visibilitychange", refrescar)
    }
  }, [sesion?.user.id])

  async function cerrarSesion() {
    await supabase.auth.signOut({
      scope: "local",
    })

    try {
      window.localStorage.removeItem(CLAVE_PANTALLA_ACTIVA)
    } catch {
      // No bloquear el cierre de sesión por almacenamiento local.
    }
    setPantalla("Dashboard")
  }

  if (cargandoSesion || cargandoPerfil) {
    return (
      <main style={paginaCarga}>
        <div style={cargador}>
          <h1 style={{ margin: 0 }}><LogoCibuspan ancho={260} /></h1>

          <p
            style={{
              margin: 0,
              color: "#6b7280",
            }}
          >
            Verificando sesión...
          </p>
        </div>
      </main>
    )
  }

  if (!sesion) {
    return <Login />
  }

  if (!perfil || !perfil.activo) {
    return <main style={paginaCarga}><p role="alert">{errorAcceso || "Tu usuario está inactivo. Consulta al administrador."}</p><button onClick={() => window.location.reload()}>Volver a verificar</button><button onClick={() => void cerrarSesion()}>Cerrar sesión</button></main>
  }

  if (perfil.rol === "MERCADERISTA" && puedeAcceder("Campo comercial") && pantallasPermitidas.every((item) => item === "Campo comercial")) {
    return (
      <Suspense fallback={<CargandoModulo />}>
        <CampoComercialMovil usuario={sesion.user.email} cerrarSesion={cerrarSesion} />
      </Suspense>
    )
  }

  if (modo === "imprimir-anexo-supermaxi" && puedeAcceder("Anexo Supermaxi")) {
    return (
      <Suspense fallback={<CargandoModulo />}>
        <ImprimirAnexoSupermaxi />
      </Suspense>
    )
  }

  function renderPantalla() {
    switch (pantalla) {
      // ---------------------------------------------------------
      // INICIO
      // ---------------------------------------------------------
      case PANTALLA_UPLOAD:
        return <Upload puedeAcceder={puedeAcceder} abrir={d => { setEntradaUpload(d); setPantalla(d.ruta) }} />
      case "Dashboard":
        return <DashboardV2 cambiarPantalla={setPantalla} />

      case "Dashboard · SKU":
        return <PanoramaSku cambiarPantalla={setPantalla} abrirDevolucion={id=>{setRevisionDevolucionId(id);setPantalla('Comercial · Devoluciones')}} />

      case "Dashboard · Visitas y rotación":
        return <DashboardVisitasRotacion cambiarPantalla={setPantalla} />

      case "Dashboard · Costos y gastos":
        return <DashboardV2 cambiarPantalla={setPantalla} tabInicial="costos_gastos" />

      case "Dashboard · Devoluciones":
        return (
          <DashboardV2
            cambiarPantalla={setPantalla}
            tabInicial="devoluciones"
          />
        )

      case "Dashboard · Rentabilidad":
        return (
          <DashboardV2
            cambiarPantalla={setPantalla}
            tabInicial="rentabilidad_piloto"
          />
        )

      // ---------------------------------------------------------
      // COMERCIAL
      // ---------------------------------------------------------
      case PANTALLA_MENU_COMERCIAL:
        return <ComercialMenu puedeAcceder={puedeAcceder} cambiarPantalla={setPantalla} />

      case "Comercial · Pedidos":
      case "Pedidos":
        return <PedidosV2 />

      case "Comercial · Devoluciones":
      case "Devoluciones":
        return <Devoluciones documentoInicialId={revisionDevolucionId} vistaInicial={entradaUpload?.id === "devolucion" ? "INGRESO" : undefined} />

      case "Dashboard · Comercial":
      case "Comercial · Análisis":
        return (
          <DashboardV2
            cambiarPantalla={setPantalla}
            tabInicial="comercial"
          />
        )

      case "Comercial · Ventas":
      case "Ventas":
      case "Ventas por cliente y SKU":
        return <VentasClienteSku />

      case "Reporte de devoluciones":
        return <ReporteDevoluciones cambiarPantalla={setPantalla} />

      case "Comercial · Descuentos":
      case "Descuentos":
      case "Descuentos y promociones":
        return <DescuentosPromociones />

      case "Comercial · Clientes":
        return <ComercialClientes cambiarPantalla={setPantalla} />

      case "Comercial · KPI KAM":
      case "KPI KAM":
        return <KpiKam cambiarPantalla={setPantalla} />

      case "Comercial · Visitas y rotación":
      case "Campo comercial":
        return <VisitasRotacion cambiarPantalla={setPantalla} />

      case "Supervisión KAM":
        return <SupervisionVisitas />

      case "Comercial · Visitas diarias":
      case "Visitas diarias":
        return <VisitasDiarias cambiarPantalla={setPantalla} />

      case "Comercial · Revisión de datos":
        return <RevisionDatosVisitas />

      case "Comercial · SKU":
        return <PantallaEnConstruccion titulo={pantalla} />

      // ---------------------------------------------------------
      // PRODUCCIÓN
      // ---------------------------------------------------------
      case "Producción · Pedidos":
        return <PedidosV2 />

      case "Producción · Resumen":
        return <ProduccionResumen puedeAcceder={puedeAcceder} cambiarPantalla={setPantalla} />

      case PANTALLA_PRODUCCION_MICROS:
        return <ProduccionMicros />

      case "Producción · Planificación":
      case "Producción · Producción":
      case "Producción":
        return <ProduccionV2 vistaInicial={entradaUpload?.id === "produccion" ? "INGRESADA" : undefined} abrirImportacion={entradaUpload?.id === "produccion"} />

      case "Producción · Fórmulas":
      case "Preformulación":
        return <Formulas />

      case "Producción · Etiquetado":
      case "Semielaborados":
        return <EtiquetadoSemielaborados />

      case "Hoja de producción":
        return <HojaProduccion />

      case "Producción · Análisis":
        return <Reportes cambiarPantalla={setPantalla} />

      case "Producción · Semielaborados":
        return <PantallaEnConstruccion titulo={pantalla} />

      case "Producción · Historial":
        return <ProduccionV2 vistaInicial="INGRESADA" soloHistorial />

      // ---------------------------------------------------------
      // INVENTARIO Y DESPACHOS
      // ---------------------------------------------------------
      case PANTALLA_MENU_INVENTARIO:
        return <InventarioDespachosMenu puedeAcceder={puedeAcceder} cambiarPantalla={setPantalla} />

      case PANTALLA_STOCK_BODEGA_PT:
        return <StockBodegaPT />

      case "Inventario y Despachos · Resumen":
      case "Inventario y Despachos · Inventario":
      case "Inventario":
        return <InventarioV2 />

      case "Inventario y Despachos · Preparación":
      case "Inventario y Despachos · Despachos":
      case "Despachos":
        return <DespachosV2 />

      case "Inventario y Despachos · Kardex":
      case "Compras · Kardex":
        return <KardexInventario abrirCargaInicial={entradaUpload?.id === "inventario"} />

      case "Inventario y Despachos · Historial":
      case "Historial despachos":
        return <HistorialDespachos />

      case "Inventario y Despachos · Documentos":
      case "Documentos":
        return <Documentos cambiarPantalla={setPantalla} />

      case "Hoja de despacho":
        return <HojaDespacho />

      case "Anexo Supermaxi":
        return <AnexoSupermaxi />

      case "Inventario y Despachos · Análisis":
        return <Reportes cambiarPantalla={setPantalla} />


      // ---------------------------------------------------------
      // COMPRAS
      // ---------------------------------------------------------
      case "Compras · Materias Primas y Empaques":
      case "Materias primas":
        return <MateriasPrimas />

      case PANTALLA_RETENCIONES_COMPRAS:
        return <RetencionesCompras />

      case PANTALLA_FACTURAS_SRI:
        return <ComprasSri puedeResolverVinculos={puedeAcceder(PANTALLA_CUENTAS_POR_PAGAR)} />

      case PANTALLA_MENU_COMPRAS:
      case "Compras · Facturas":
      case PANTALLA_FACTURAS_COMPRAS:
        return <ComprasResumen facturas={pantalla !== PANTALLA_MENU_COMPRAS} puedeAcceder={puedeAcceder} cambiarPantalla={setPantalla} />

      case PANTALLA_NOTAS_VENTA:
        return <ComprasDocumentos key={pantalla} tipo="notas" />

      case PANTALLA_NO_DEDUCIBLES:
        return <ComprasDocumentos key={pantalla} tipo="noDeducibles" />

      case PANTALLA_ANTICIPAR_COMPRAS:
        return <ComprasAnticipar />

      case "Compras · Proveedores":
      case "Compras · Costos":
      case "Compras · Historial":
      case "Compras · Análisis":
        return <PantallaEnConstruccion titulo={pantalla} />

      // ---------------------------------------------------------
      // PAGOS Y FINANZAS
      // ---------------------------------------------------------
      case "Pagos y Finanzas · Resultados":
        return <CostosIndirectos vistaInicial={entradaUpload?.id === "balance_resultados" ? "IMPORTAR" : undefined} />

      case "Pagos y Finanzas · Rentabilidad":
        return <RentabilidadComercial />

      case "Pagos y Finanzas · Clasificación de gastos":
        return <ClasificacionGastos />

      case "Pagos y Finanzas · Importación contable":
        return <ImportacionContable cambiarPantalla={setPantalla} />

      case PANTALLA_MENU_FINANZAS:
        return <FinanzasResumen puedeAcceder={puedeAcceder} cambiarPantalla={setPantalla} />
      case PANTALLA_REPORTES_FINANZAS:
        return <ReportesFinanzas />
      case PANTALLA_IMPUESTOS:
        return <Impuestos alEnviar={() => setPantalla(PANTALLA_CUENTAS_POR_PAGAR)} />
      case PANTALLA_PRESTAMOS:
        return <Prestamos alEnviar={() => setPantalla(PANTALLA_CUENTAS_POR_PAGAR)} />

      case PANTALLA_CUENTAS_POR_PAGAR:
      case PANTALLA_PAGOS_SEMANALES:
      case PANTALLA_PAGOS_ANTERIOR:
        return <FinanzasPagosCompras semanal={pantalla !== PANTALLA_CUENTAS_POR_PAGAR} semanaInicial={semanaPagosAnticipos}
          cargaNomina={cargaNomina}
          puedeAbrirPagosSemanales={puedeAcceder(PANTALLA_PAGOS_SEMANALES)}
          cambiarPantalla={setPantalla} />

      case PANTALLA_ANTICIPOS:
        return <Anticipos puedeAbrirPagosSemanales={puedeAcceder(PANTALLA_PAGOS_SEMANALES)}
          alProgramar={semana => { setSemanaPagosAnticipos(semana); setPantalla(PANTALLA_PAGOS_SEMANALES) }} />

      case PANTALLA_RETENCIONES:
        return <ReglasRetenciones />

      case "Pagos y Finanzas · Historial":
      case "Pagos y gastos":
        return <PagosGastos />

      case "Pagos y Finanzas · Roles de pago":
      case "Roles de pago":
        return <RolesPago alCargarPagos={resultado => { setCargaNomina(resultado); setPantalla(PANTALLA_CUENTAS_POR_PAGAR) }} alVerCuentas={() => { setCargaNomina(undefined); setPantalla(PANTALLA_CUENTAS_POR_PAGAR) }} vista={vistaRolesPago} setVista={setVistaRolesPago} />

      case "Costos indirectos":
        return <CostosIndirectos />

      case "Rentabilidad por SKU":
        return <ReporteRentabilidadSku />

      case "Simulador":
        return <SimuladorRentabilidad />

      case "Pagos y Finanzas · Análisis":
      case "Reportes":
        return <Reportes cambiarPantalla={setPantalla} />

      case PANTALLA_CXC:
      case PANTALLA_COBROS:
        return <CobrosConciliacion key={pantalla} puedeEditar={puedeAcceder(PANTALLA_CXC)} puedeConciliar={puedeAcceder(PANTALLA_COBROS)} tabInicial={entradaUpload?.id === "favorita" || entradaUpload?.id === "santamaria" ? "Documentos de pago" : pantalla === PANTALLA_COBROS ? "Conciliar" : "Facturas y saldos"} />
      case "Pagos y Finanzas · Tesorería":
        return <FlujoCaja />

      // ---------------------------------------------------------
      // ADMINISTRACIÓN
      // ---------------------------------------------------------
      case "Administración · Usuarios y Permisos":
      case "Usuarios y permisos":
        return <UsuariosPermisos />

      case "Administración · Resumen":
      case "Administración":
        return <Administracion cambiarPantalla={setPantalla} />

      case "Administración · Maestros":
      case "Administración · Configuración":
      case "Administración · Importaciones":
      case "Administración · Auditoría":
      case "Administración · Sistema":
        return <PantallaEnConstruccion titulo={pantalla} />

      default:
        return <PantallaEnConstruccion titulo={pantalla} />
    }
  }

  return (
    <Layout
      pantalla={pantalla}
      cambiarPantalla={setPantalla}
      cerrarSesion={cerrarSesion}
      usuario={sesion.user.email}
      puedeAcceder={puedeAcceder}
      regresarRolesPago={enRolesPago && vistaRolesPago !== "MENU" ? () => setVistaRolesPago("MENU") : undefined}
    >
      {entradaUpload && pantalla === entradaUpload.ruta && puedeAcceder(pantalla) && <div style={{ padding: "12px 20px" }}><button onClick={() => setPantalla(PANTALLA_UPLOAD)}>← Volver a UPLOAD</button><span style={{ marginLeft: 12 }}>{entradaUpload.nombre}</span></div>}
      <Suspense fallback={<CargandoModulo />}>
        {puedeAcceder(pantalla) ? renderPantalla() : <section style={{ padding: 24 }}><p role="alert">No tienes acceso a esta pantalla. Solicita al administrador los permisos correspondientes.</p></section>}
      </Suspense>
    </Layout>
  )
}

function CargandoModulo() {
  return (
    <section style={cargaModulo}>
      <LogoCibuspan ancho={132} />
      <div>
        <strong style={{ display: "block", color: "#25272b" }}>Abriendo módulo…</strong>
        <small style={{ color: "#6b7280" }}>Cargando solo la información necesaria.</small>
      </div>
    </section>
  )
}

const cargaModulo = {
  minHeight: "220px",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  gap: "12px",
  padding: "28px",
}

const paginaCarga = {
  minHeight: "100vh",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: "24px",
  background: "var(--cibuspan-fondo)",
}

const cargador = {
  display: "flex",
  flexDirection: "column" as const,
  alignItems: "center",
  gap: "14px",
}

export default App
