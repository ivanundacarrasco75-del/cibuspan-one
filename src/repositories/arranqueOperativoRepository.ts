import { supabase } from "../lib/supabase"
import type { AlcanceArranque, CatalogoArranque, ConteosArranque, EstadoArranque, VistaArranque } from "../utils/arranqueOperativo"
import { crearControlArranque, type IntentoArranque } from "../utils/controlArranque"
async function sesion(esperado?: string) {
  const { data: { user }, error } = await supabase.auth.getUser()
  if (error || !user || (esperado && esperado !== user.id)) throw new Error("Inicia sesión con el usuario que preparó el corte.")
  return user.id
}
export async function consultarArranqueOperativo(): Promise<EstadoArranque> {
  const { data, error } = await supabase.rpc("inv_arranque_estado")
  if (error?.code === "PGRST202" || error?.code === "42883") return { instalado: false, aplicado: false, puede_preparar: false, hoy: "" }
  if (error) throw new Error(`No se pudo consultar el arranque. ${error.message}`)
  return data as EstadoArranque
}
export async function obtenerCatalogoArranque() {
  const { data, error } = await supabase.rpc("inv_arranque_catalogo")
  if (error) throw new Error(error.message)
  const catalogo = data as CatalogoArranque
  if (catalogo.pt.length) {
    const { data: productos, error: errorProductos } = await supabase.from("productos")
      .select("id,codigo_lote,vida_util_dias").in("id", catalogo.pt.map(a => a.id))
    if (errorProductos) throw new Error(`No se pudieron consultar las reglas de lote y vencimiento. ${errorProductos.message}`)
    const reglas = new Map((productos ?? []).map(p => [p.id, p]))
    catalogo.pt = catalogo.pt.map(a => ({ ...a, codigo_lote: reglas.get(a.id)?.codigo_lote ?? null, vida_util_dias: reglas.get(a.id)?.vida_util_dias ?? null }))
  }
  return catalogo
}
export async function preverArranqueOperativo(inicio: string, conteos: ConteosArranque) {
  const { data, error } = await supabase.rpc(conteos.alcance === "MP" ? "inv_arranque_prever_mp" : "inv_arranque_prever", { p_inicio: inicio, p_conteos: conteos })
  if (error) throw new Error(error.message)
  return data as VistaArranque
}
export async function contextoBorradorArranque(alcance: AlcanceArranque) {
  const usuarioId = await sesion()
  const clave = `cibuspan:arranque:borrador:v1:${encodeURIComponent(import.meta.env.VITE_SUPABASE_URL)}:${usuarioId}`
  return { usuarioId, clave: alcance === "COMPLETO" ? clave : clave + ":" + alcance.toLowerCase() }
}
async function control(alcance: AlcanceArranque, esperado?: string) {
  const usuarioId = await sesion(esperado)
  let almacen: Storage
  try { almacen = window.localStorage } catch { throw new Error("Habilita el almacenamiento del navegador para conservar el intento.") }
  const url = import.meta.env.VITE_SUPABASE_URL
  const proyecto = alcance === "COMPLETO" ? url : `${url}:${alcance}`
  return crearControlArranque({ almacen, proyecto, usuarioId,
    aplicar: async s => {
      const argumentos = { p_solicitud: s.id, p_inicio: s.inicio, p_conteos: s.conteos, p_token: s.token, p_conteo_completo: true, p_usuario: usuarioId }
      const { data, error } = s.conteos.alcance === "MP"
        ? await supabase.rpc("inv_arranque_confirmar_mp", argumentos)
        : await supabase.rpc("inv_arranque_confirmar", { ...argumentos, p_pedidos_revisados: true })
      if (error) throw new Error(error.message); return data
    },
    resolver: async id => {
      const { data, error } = await supabase.rpc("inv_arranque_resolver", { p_solicitud: id, p_usuario: usuarioId })
      if (error) throw new Error(error.message); return data
    },
  })
}
export async function intentosArranquePendientes(alcance: AlcanceArranque) { return (await control(alcance)).listar() }
export async function aplicarArranqueOperativo(s: IntentoArranque) { return (await control(s.conteos.alcance ?? "COMPLETO", s.usuarioId)).aplicar(s) }
export async function resolverArranqueOperativo(s: IntentoArranque) { return (await control(s.conteos.alcance ?? "COMPLETO", s.usuarioId)).resolver(s.id) }
export async function informeArranqueOperativo(alcance?: AlcanceArranque) {
  const { data, error } = await supabase.rpc(alcance === "MP" ? "inv_arranque_reporte_mp" : "inv_arranque_reporte")
  if (error) throw new Error(error.message); return data as Record<string, unknown> | null
}
