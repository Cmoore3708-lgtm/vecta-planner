-- Allow unambiguous position-first descriptions on separately priced tyre lines.
-- Existing payment-date and money rules remain unchanged.
set local lock_timeout='5s';

create or replace function public.vecta_loyalty_tyre_description(p_text text) returns boolean
language sql immutable set search_path='' as $$
 select coalesce(p_text,'') !~* '\m(inspection|inspect|advisory|advisories|check|checks|pressure|tpms|sensor|sensors|puncture|rotation|tracking|alignment|disposal|service|servicing|mot|brakes?|clutch|diagnostics?|battery|suspension|oil|filters?)\M'
    and (coalesce(p_text,'') ~* '^[[:space:]]*(tyres?|tires?)($|[^a-z])'
     or coalesce(p_text,'') ~* '\m(supply|supplied|fit|fitted|replace|replaced|replacement|mount|mounted|install|installed|new)\M[^\n]{0,100}\m(tyres?|tires?)\M'
     or coalesce(p_text,'') ~* '^[[:space:]]*([0-9]+[[:space:]]*[×x][[:space:]]*)?[0-9]{3}/[0-9]{2}[[:space:]]*[zr]{1,2}[[:space:]]*[0-9]{2}($|[^0-9])'
     or translate(btrim(coalesce(p_text,'')),'‐‑–—','----') ~*
        '^(([0-9]+[[:blank:]]*[x×]?|one|two|three|four)[[:blank:]]+)?((front|rear|left|right|near[ -]?side|off[ -]?side|driver(''s)?|passenger(''s)?|[on][/-]?s([/-]?[fr])?)[[:blank:]-]+){1,3}(tyres?|tires?)[.]?$');
$$;
