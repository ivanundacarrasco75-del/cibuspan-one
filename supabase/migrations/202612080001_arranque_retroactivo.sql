-- Solo cambia la restricción de fecha. Conserva bloqueos y confirmación única.
begin;
set local lock_timeout='5s';
do $cambio$
declare f regprocedure:=to_regprocedure('public.inv_arranque_plan(jsonb,date,jsonb)'); def text;
 antes text:=$a$if p_inicio is null or p_inicio<h or p_inicio>h+1 then raise exception 'Elige inicio hoy o mañana, con conteo físico al cierre del día anterior.'; end if;$a$;
 despues text:=$b$if p_inicio is null or p_inicio>h+1 then raise exception 'Elige la fecha real de inicio, hasta mañana, con inventario al cierre del día anterior.'; end if;$b$;
begin
 if f is null then raise exception 'Falta el contrato de arranque. No se modificó el corte.'; end if;
 def:=replace(pg_get_functiondef(f),E'\r\n',E'\n');
 if strpos(def,despues)>0 then return; end if;
 if strpos(def,antes)=0 or (length(def)-length(replace(def,antes,'')))/length(antes)<>1 then
   raise exception 'La función de arranque cambió. Revisar antes de instalar.'; end if;
 execute replace(def,antes,despues);
end $cambio$;
commit;
