import { supabase } from "../lib/supabase"
import { consultaConSesion } from "../lib/consultaConSesion"
import type { UltimaCargaUpload } from "../utils/catalogoUpload"

export async function consultarUltimasCargas(): Promise<UltimaCargaUpload[]> {
  const { data, error } = await consultaConSesion(supabase.auth, () => supabase.rpc("upload_consultar"), "últimas cargas")
  if (error) throw new Error(error.message)
  return (data ?? []) as UltimaCargaUpload[]
}
