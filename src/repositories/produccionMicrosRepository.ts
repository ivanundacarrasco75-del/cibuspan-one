import {supabase} from "../lib/supabase"
export type VinculoMicro={micro_id:string;articulo_id:string}
export type CatalogoMicros={recetas:{micro_id:string;formula_version_id:string;numero_version:number;micro_nombre:string;formula_nombre:string}[];
 articulos:{id:string;codigo:string;nombre:string;unidad:string}[];vinculos:VinculoMicro[]}
export type PreviaMicro={micro_id:string;micro:string;version_id:string;version:number;formula:string;revision:string;cantidad_micros:number;peso_kg:number;
 consumos:{id:string;codigo:string;nombre:string;unidad:string;cantidad:number}[]}
export type DatosMicro={micro_id:string;version_id:string;revision:string;cantidad_micros:number;peso_kg:number;articulo_id:string;fecha:string;lote:string;observaciones:string;confirmado:boolean;consumos:{id:string;cantidad:number}[]}
export type IntentoMicro={id:string;usuario:string;datos:DatosMicro}
export type ResultadoMicro={id:string;actor:string;fecha:string;lote:string;receta:PreviaMicro;declarado:DatosMicro;responsable:string;creado_en:string;articulo:{codigo:string;nombre:string;unidad:string}}
async function rpc<T>(nombre:string,datos:Record<string,unknown>={}):Promise<T>{
 const {data,error}=await supabase.rpc(nombre,datos);if(error)throw new Error(error.message);return data as T
}
export const catalogoProduccionMicros=()=>rpc<CatalogoMicros>('pm_catalogo')
export const vinculosProduccionMicros=()=>rpc<VinculoMicro[]>('pm_vinculos')
export const preverProduccionMicro=(version:string,micro:string,cantidad:number)=>rpc<PreviaMicro>('pm_prever',{p_version:version,p_micro:micro,p_cantidad:cantidad})
export const guardarProduccionMicro=(s:IntentoMicro)=>rpc<ResultadoMicro>('pm_guardar',{p_id:s.id,p_usuario:s.usuario,p_datos:s.datos})
export const resolverProduccionMicro=(s:IntentoMicro)=>rpc<{estado:'CONFIRMADA'|'CANCELADA';resultado?:ResultadoMicro}>('pm_resolver',{p_id:s.id,p_usuario:s.usuario})
export const historialProduccionMicros=(pagina:number)=>rpc<{total:number;filas:{id:string;datos:ResultadoMicro}[]}>('pm_historial',{p_pagina:pagina})
export async function contextoProduccionMicros(){
 const {data,error}=await supabase.auth.getSession();if(error||!data.session)throw new Error('Inicia sesión para registrar micros.')
 return {usuario:data.session.user.id,clave:`cibuspan:produccion-micros:v1:${import.meta.env.VITE_SUPABASE_URL}:${data.session.user.id}`}
}
