-- Nutri only. The existing submit_questionnaire RPC locks the assignment, verifies
-- its patient/version/period and stores the original questions alongside the answers.
-- Replacing this private validator retains its ACL and requires no data migration.
create or replace function private.validate_questionnaire(p_data jsonb, p_answers jsonb)
returns void
language plpgsql immutable
set search_path = ''
as $function$
declare
  v_question jsonb;
  v_answer jsonb;
  v_option jsonb;
  v_selected jsonb;
  v_id text;
  v_key text;
  v_ids text[] := array[]::text[];
  v_type text;
  v_multiple boolean;
  v_required boolean;
  v_max numeric;
  v_number numeric;
begin
  if pg_catalog.jsonb_typeof(p_data) is distinct from 'object'
    or pg_catalog.jsonb_typeof(p_data->'questions') is distinct from 'array'
    or pg_catalog.jsonb_typeof(p_answers) is distinct from 'object'
    or pg_catalog.octet_length(p_answers::text) > 65536 then
    raise exception 'Questionário ou respostas inválidos' using errcode = '22023';
  end if;
  if pg_catalog.jsonb_array_length(p_data->'questions') not between 1 and 60 then
    raise exception 'Questionário precisa de 1 a 60 perguntas' using errcode = '22023';
  end if;

  for v_question in select value from pg_catalog.jsonb_array_elements(p_data->'questions') loop
    v_id := v_question->>'id';
    v_type := v_question->>'type';
    if pg_catalog.jsonb_typeof(v_question) is distinct from 'object'
      or pg_catalog.jsonb_typeof(v_question->'id') is distinct from 'string'
      or v_id !~ '^[A-Za-z0-9_-]{1,80}$' or v_id in ('__proto__','constructor','prototype') or v_id = any(v_ids)
      or pg_catalog.jsonb_typeof(v_question->'title') is distinct from 'string'
      or pg_catalog.length(pg_catalog.btrim(v_question->>'title')) not between 1 and 300
      or v_type is null or v_type not in ('text','scale','choice')
      or (v_question ? 'required' and pg_catalog.jsonb_typeof(v_question->'required') is distinct from 'boolean')
      or (v_question ? 'multiple' and pg_catalog.jsonb_typeof(v_question->'multiple') is distinct from 'boolean') then
      raise exception 'Definição de pergunta inválida' using errcode = '22023';
    end if;
    v_ids := pg_catalog.array_append(v_ids,v_id);
    v_required := coalesce((v_question->>'required')::boolean,false);
    v_multiple := coalesce((v_question->>'multiple')::boolean,false);
    if v_multiple and (v_type <> 'choice' or v_question->>'visual' = 'faces') then
      raise exception 'A seleção de várias opções só se aplica à múltipla escolha' using errcode = '22023';
    end if;
    v_max := 10;
    if v_type = 'scale' and v_question ? 'max' then
      if pg_catalog.jsonb_typeof(v_question->'max') is distinct from 'number' then
        raise exception 'Máximo da escala inválido' using errcode = '22023';
      end if;
      v_max := (v_question->>'max')::numeric;
      if v_max <> pg_catalog.trunc(v_max) or v_max not between 1 and 2147483647 then
        raise exception 'Máximo da escala deve ser inteiro positivo até 2147483647' using errcode = '22023';
      end if;
    end if;
    if v_type = 'choice' then
      if pg_catalog.jsonb_typeof(v_question->'options') is distinct from 'array' then
        raise exception 'Opções inválidas' using errcode = '22023';
      end if;
      if pg_catalog.jsonb_array_length(v_question->'options') not between 1 and 30 then
        raise exception 'Quantidade de opções inválida' using errcode = '22023';
      end if;
      for v_option in select value from pg_catalog.jsonb_array_elements(v_question->'options') loop
        if pg_catalog.jsonb_typeof(v_option) is distinct from 'string'
          or pg_catalog.length(pg_catalog.btrim(v_option #>> '{}')) not between 1 and 300 then
          raise exception 'Opção inválida' using errcode = '22023';
        end if;
      end loop;
    end if;

    v_answer := p_answers->v_id;
    if v_answer is null or v_answer = 'null'::jsonb
      or (not v_multiple and pg_catalog.jsonb_typeof(v_answer) = 'string' and pg_catalog.length(pg_catalog.btrim(v_answer #>> '{}')) = 0)
      or (v_multiple and v_answer = '[]'::jsonb) then
      if v_required then
        raise exception 'Resposta obrigatória ausente: %',v_id using errcode = '22023';
      end if;
      continue;
    end if;
    if v_multiple then
      if pg_catalog.jsonb_typeof(v_answer) is distinct from 'array' then
        raise exception 'Informe as opções selecionadas: %',v_id using errcode = '22023';
      end if;
      if pg_catalog.jsonb_array_length(v_answer) > pg_catalog.jsonb_array_length(v_question->'options')
        or exists (select 1 from pg_catalog.jsonb_array_elements(v_answer) group by value having count(*) > 1) then
        raise exception 'Seleção repetida ou excedente: %',v_id using errcode = '22023';
      end if;
      for v_selected in select value from pg_catalog.jsonb_array_elements(v_answer) loop
        if pg_catalog.jsonb_typeof(v_selected) is distinct from 'string'
          or not (v_question->'options' @> pg_catalog.jsonb_build_array(v_selected)) then
          raise exception 'Resposta fora das opções: %',v_id using errcode = '22023';
        end if;
      end loop;
    elsif v_type in ('text','choice') then
      if pg_catalog.jsonb_typeof(v_answer) is distinct from 'string' or pg_catalog.length(v_answer #>> '{}') > 4000 then
        raise exception 'Resposta textual inválida: %',v_id using errcode = '22023';
      end if;
      if v_type = 'choice' and not (v_question->'options' @> pg_catalog.jsonb_build_array(v_answer)) then
        raise exception 'Resposta fora das opções: %',v_id using errcode = '22023';
      end if;
    else
      if pg_catalog.jsonb_typeof(v_answer) is distinct from 'number' then
        raise exception 'Escala deve ser numérica: %',v_id using errcode = '22023';
      end if;
      v_number := (v_answer #>> '{}')::numeric;
      if v_number <> pg_catalog.trunc(v_number) or v_number not between 0 and v_max then
        raise exception 'Escala deve ser inteiro de 0 a %: %',v_max,v_id using errcode = '22023';
      end if;
    end if;
  end loop;
  for v_key in select pg_catalog.jsonb_object_keys(p_answers) loop
    if not (v_key = any(v_ids)) then raise exception 'Pergunta desconhecida: %',v_key using errcode = '22023'; end if;
  end loop;
end;
$function$;
