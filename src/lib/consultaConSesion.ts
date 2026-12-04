type Sesion = { user: { id: string }; access_token: string }
type RespuestaSesion = { data: { session: Sesion | null }; error: { message: string } | null }
type Autenticacion = { getSession: () => Promise<RespuestaSesion>; refreshSession: () => Promise<RespuestaSesion> }
type ErrorConsulta = { code?: string; message: string }
type RespuestaConsulta<T> = { data: T | null; error: ErrorConsulta | null; status?: number }
const renovaciones = new WeakMap<Autenticacion, Promise<Sesion>>()
const iniciarSesion = () => new Error("No se pudo validar tu sesión. Cierra sesión y vuelve a ingresar para consultar los datos.")
function mismaSesion(sesion: Sesion | null, usuario: string): asserts sesion is Sesion {
  if (!sesion?.access_token || sesion.user.id !== usuario) throw iniciarSesion()
}
function errorDeSesion(r: RespuestaConsulta<unknown>) {
  return r.status === 401 || ["PGRST301", "PGRST303"].includes(r.error?.code ?? "") ||
    (r.error?.code === "42501" && /^permission denied for (function|view|table) /i.test(r.error.message))
}
async function renovar(auth: Autenticacion) {
  let pendiente = renovaciones.get(auth)
  if (!pendiente) {
    pendiente = auth.refreshSession().then(r => {
      if (r.error || !r.data.session?.access_token) throw iniciarSesion()
      return r.data.session
    })
    renovaciones.set(auth, pendiente)
    void pendiente.finally(() => { if (renovaciones.get(auth) === pendiente) renovaciones.delete(auth) }).catch(() => {})
  }
  return pendiente
}
// Exclusivamente consultas de lectura. Nunca envolver pagos/conciliaciones ni
// otras escrituras: una respuesta perdida no autoriza repetir un movimiento.
export async function consultaConSesion<T>(auth: Autenticacion, consulta: () => PromiseLike<RespuestaConsulta<T>>, nombre: string): Promise<RespuestaConsulta<T>> {
  const inicial = await auth.getSession()
  if (inicial.error || !inicial.data.session?.access_token) throw iniciarSesion()
  const usuario = inicial.data.session.user.id, token = inicial.data.session.access_token
  let respuesta = await consulta()
  if (respuesta.error && errorDeSesion(respuesta)) {
    const actual = await auth.getSession()
    if (actual.error) throw iniciarSesion()
    mismaSesion(actual.data.session, usuario)
    // Otra consulta o el SDK pueden haber renovado mientras llegaba el error.
    if (actual.data.session.access_token === token) mismaSesion(await renovar(auth), usuario)
    const renovada = await auth.getSession()
    if (renovada.error) throw iniciarSesion()
    mismaSesion(renovada.data.session, usuario)
    respuesta = await consulta()
    if (respuesta.error && errorDeSesion(respuesta)) {
      throw new Error(`No se pudo autorizar la consulta de ${nombre}. Cierra sesión y vuelve a ingresar; si continúa, revisa los permisos del usuario.`)
    }
  }
  const final = await auth.getSession()
  if (final.error) throw iniciarSesion()
  mismaSesion(final.data.session, usuario)
  return respuesta
}
