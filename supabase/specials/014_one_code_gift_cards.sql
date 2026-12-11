-- 014: one code per gift card. The code issued at the sale (XXXX-XXXX) is now
-- also the code typed at the counter. The card must still be claimed in the
-- app first: an unclaimed code at the counter answers 'not_claimed' and takes
-- nothing.
--
-- Both codes work for now. App 1.0.7 still shows the 6-digit code that changes
-- every minute, so the counter accepts that too until people have moved on.
-- Nothing is dropped here: gift_card_code() and gift_code_at() stay.
--
-- Also: the merchant list gains 'closed_cards' (fully used and cancelled
-- cards), so the history can show Completed and Cancelled. 'cards' keeps its
-- old meaning (open cards only), so older dashboards and apps are unaffected.

-- ── Which card does a typed counter code point at? ────────────────────────
-- 8 letters/digits  -> the card's own code, at this business, whatever its status
-- 6 digits          -> the old changing code, active cards only
-- anything else     -> kind is null (bad code)
create or replace function public.gift_counter_match(p_merchant_id uuid, p_code text)
returns jsonb
language plpgsql stable
set search_path to 'public', 'extensions'
as $$
declare
  v_norm text := public.gift_normalize_code(p_code);
  v_digits text := regexp_replace(coalesce(p_code, ''), '\D', '', 'g');
  v_minute bigint;
  v_id uuid;
begin
  if length(v_norm) = 8 then
    select g.id into v_id from public.gift_cards g
    where g.claim_code = v_norm and g.merchant_id = p_merchant_id;
    return jsonb_build_object('kind', 'card', 'card_id', v_id);
  end if;

  if length(v_digits) = 6 then
    v_minute := floor(extract(epoch from now()) / 60);
    select g.id into v_id
    from public.gift_cards g
    where g.merchant_id = p_merchant_id and g.status = 'active'
      and (public.gift_code_at(g.secret, v_minute) = v_digits or public.gift_code_at(g.secret, v_minute - 1) = v_digits)
    limit 1;
    return jsonb_build_object('kind', 'rotating', 'card_id', v_id);
  end if;

  return jsonb_build_object('kind', null, 'card_id', null);
end;
$$;

revoke execute on function public.gift_counter_match(uuid, text) from public, anon, authenticated;

-- ── What the customer's app sees ──────────────────────────────────────────
-- 'claim_code' keeps its old meaning (only while unclaimed) so 1.0.7 behaves
-- as before. 'spend_code' is new: the same code, shown to the holder of an
-- active card to read out at the counter. The buyer stops seeing it once
-- someone else has claimed the card.
create or replace function public.gift_card_public(g public.gift_cards)
returns jsonb
language sql stable
set search_path to 'public'
as $$
  select jsonb_build_object(
    'id', g.id,
    'merchant_id', g.merchant_id,
    'business_name', m.business_name,
    'logo_url', m.logo_url,
    'card_color', coalesce(lc.card_color, '#00605A'),
    'for_name', g.for_name,
    'from_name', g.from_name,
    'note', g.note,
    'amount_cents', g.amount_cents,
    'balance_cents', g.balance_cents,
    'status', g.status,
    'claim_code', case when g.status = 'unclaimed' then public.gift_format_code(g.claim_code) else null end,
    'spend_code', case when g.status = 'active' and g.claimed_by = auth.uid() then public.gift_format_code(g.claim_code) else null end,
    'claimed_at', g.claimed_at,
    'expires_at', g.expires_at,
    'created_at', g.created_at,
    'is_mine', coalesce(g.claimed_by = auth.uid(), false),
    'is_sent', coalesce(g.buyer_user_id = auth.uid(), false)
  )
  from public.merchants m
  left join public.loyalty_cards lc on lc.merchant_id = m.id and lc.is_active
  where m.id = g.merchant_id;
$$;

-- ── Counter: what a code points at, before taking anything ────────────────
create or replace function public.lookup_gift_card_code(p_merchant_id uuid, p_code text)
returns jsonb
language plpgsql security definer
set search_path to 'public', 'extensions'
as $$
declare
  v_match jsonb;
  v_card public.gift_cards;
  v_holder record;
begin
  if not public.counter_can_act(p_merchant_id) then
    return jsonb_build_object('ok', false, 'error', 'unauthorized');
  end if;
  v_match := public.gift_counter_match(p_merchant_id, p_code);
  if v_match->>'kind' is null then
    return jsonb_build_object('ok', false, 'error', 'bad_code');
  end if;
  if public.gift_too_many_tries('redeem', 30) then
    return jsonb_build_object('ok', false, 'error', 'too_many_tries');
  end if;

  select g.* into v_card from public.gift_cards g where g.id = (v_match->>'card_id')::uuid;
  if not found then
    perform public.gift_note_bad_try('redeem');
    return jsonb_build_object('ok', false, 'error', 'code_not_found');
  end if;
  if v_card.status = 'unclaimed' then
    return jsonb_build_object('ok', false, 'error', 'not_claimed', 'for_name', v_card.for_name);
  end if;
  if v_card.status = 'void' then
    return jsonb_build_object('ok', false, 'error', 'void');
  end if;
  if v_card.status = 'used' then
    return jsonb_build_object('ok', false, 'error', 'used_up');
  end if;
  if v_card.expires_at is not null and v_card.expires_at < now() then
    return jsonb_build_object('ok', false, 'error', 'expired');
  end if;

  select first_name, last_name into v_holder from public.users where id = v_card.claimed_by;
  return jsonb_build_object(
    'ok', true,
    'card_id', v_card.id,
    'holder_name', trim(coalesce(v_holder.first_name, '') || ' ' || coalesce(left(v_holder.last_name, 1) || '.', '')),
    'from_name', v_card.from_name,
    'balance_cents', v_card.balance_cents,
    'amount_cents', v_card.amount_cents,
    'created_at', v_card.created_at,
    'expires_at', v_card.expires_at
  );
end;
$$;

-- ── Counter: take money off the card ──────────────────────────────────────
create or replace function public.redeem_gift_card(
  p_merchant_id uuid,
  p_code text,
  p_amount_cents int,
  p_staff_id uuid default null,
  p_earn_stamp boolean default true
)
returns jsonb
language plpgsql security definer
set search_path to 'public', 'extensions'
as $$
declare
  v_merchant record;
  v_match jsonb;
  v_card public.gift_cards;
  v_holder record;
  v_stamped boolean := false;
  v_stamp_res jsonb;
begin
  if not public.counter_can_act(p_merchant_id) then
    return jsonb_build_object('ok', false, 'error', 'unauthorized');
  end if;

  select is_active, gift_cards_enabled, business_name into v_merchant
  from public.merchants where id = p_merchant_id;
  if not found or not coalesce(v_merchant.is_active, false) then
    return jsonb_build_object('ok', false, 'error', 'merchant_not_active');
  end if;

  p_staff_id := coalesce(public.counter_staff_id(p_merchant_id), p_staff_id);
  if p_staff_id is not null and not exists (
    select 1 from public.staff where id = p_staff_id and merchant_id = p_merchant_id and is_active
  ) then
    return jsonb_build_object('ok', false, 'error', 'invalid_staff');
  end if;

  v_match := public.gift_counter_match(p_merchant_id, p_code);
  if v_match->>'kind' is null then
    return jsonb_build_object('ok', false, 'error', 'bad_code');
  end if;
  if public.gift_too_many_tries('redeem', 30) then
    return jsonb_build_object('ok', false, 'error', 'too_many_tries');
  end if;

  select g.* into v_card from public.gift_cards g
  where g.id = (v_match->>'card_id')::uuid
  for update;

  if not found then
    perform public.gift_note_bad_try('redeem');
    return jsonb_build_object('ok', false, 'error', 'code_not_found');
  end if;
  -- Checked after the lock, so two tills at once can't both spend the last dollar
  if v_card.status = 'unclaimed' then
    return jsonb_build_object('ok', false, 'error', 'not_claimed', 'for_name', v_card.for_name);
  end if;
  if v_card.status = 'void' then
    return jsonb_build_object('ok', false, 'error', 'void');
  end if;
  if v_card.status = 'used' then
    return jsonb_build_object('ok', false, 'error', 'used_up');
  end if;
  if v_card.expires_at is not null and v_card.expires_at < now() then
    return jsonb_build_object('ok', false, 'error', 'expired');
  end if;

  select first_name, last_name, personal_pin into v_holder from public.users where id = v_card.claimed_by;

  if p_amount_cents is null or p_amount_cents <= 0 then
    return jsonb_build_object('ok', false, 'error', 'bad_amount');
  end if;
  if p_amount_cents > v_card.balance_cents then
    return jsonb_build_object('ok', false, 'error', 'insufficient',
      'balance_cents', v_card.balance_cents,
      'holder_name', trim(coalesce(v_holder.first_name, '') || ' ' || coalesce(left(v_holder.last_name, 1) || '.', '')));
  end if;

  update public.gift_cards
    set balance_cents = balance_cents - p_amount_cents,
        status = case when balance_cents - p_amount_cents = 0 then 'used' else 'active' end
  where id = v_card.id
  returning * into v_card;

  insert into public.gift_card_events (gift_card_id, merchant_id, type, amount_cents, balance_after_cents, user_id, actor_id, staff_id)
  values (v_card.id, p_merchant_id, 'redeem', -p_amount_cents, v_card.balance_cents, v_card.claimed_by, auth.uid(), p_staff_id);

  if p_earn_stamp and v_holder.personal_pin is not null then
    begin
      v_stamp_res := public.issue_stamp_by_personal_pin(v_holder.personal_pin, p_merchant_id, p_staff_id, 1, true);
      v_stamped := coalesce((v_stamp_res->>'success')::boolean, false);
    exception when others then
      v_stamped := false;
    end;
  end if;

  perform public.queue_consumer_push(
    v_card.claimed_by,
    format('$%s used at %s', to_char(p_amount_cents / 100.0, 'FM999990.00'), v_merchant.business_name),
    case when v_card.balance_cents = 0 then 'That used up your gift card. Thanks for coming in!'
         else format('$%s left on your gift card.', to_char(v_card.balance_cents / 100.0, 'FM999990.00')) end
  );

  return jsonb_build_object(
    'ok', true,
    'card_id', v_card.id,
    'holder_name', trim(coalesce(v_holder.first_name, '') || ' ' || coalesce(left(v_holder.last_name, 1) || '.', '')),
    'taken_cents', p_amount_cents,
    'balance_cents', v_card.balance_cents,
    'used_up', v_card.balance_cents = 0,
    'stamped', v_stamped
  );
end;
$$;

-- ── Merchant: the ledger page ─────────────────────────────────────────────
-- 'cards'  : open cards, as before, each now with 'code' (the card's one code)
-- 'closed_cards' : fully used ('used' = Completed) and cancelled ('void'), newest first
create or replace function public.list_gift_cards(p_merchant_id uuid)
returns jsonb
language plpgsql stable security definer
set search_path to 'public'
as $$
declare
  v_month_start timestamptz := date_trunc('month', timezone('America/Nassau', now())) at time zone 'America/Nassau';
begin
  if not public.specials_can_manage(p_merchant_id) then
    return jsonb_build_object('ok', false, 'error', 'unauthorized');
  end if;

  return jsonb_build_object(
    'ok', true,
    'enabled', (select gift_cards_enabled from public.merchants where id = p_merchant_id),
    'summary', jsonb_build_object(
      'outstanding_cents', coalesce((select sum(balance_cents) from public.gift_cards where merchant_id = p_merchant_id and status in ('unclaimed', 'active')), 0),
      'outstanding_count', (select count(*) from public.gift_cards where merchant_id = p_merchant_id and status in ('unclaimed', 'active') and balance_cents > 0),
      'issued_month_cents', coalesce((select sum(amount_cents) from public.gift_card_events where merchant_id = p_merchant_id and type = 'issue' and created_at >= v_month_start), 0),
      'issued_month_count', (select count(*) from public.gift_card_events where merchant_id = p_merchant_id and type = 'issue' and created_at >= v_month_start),
      'used_month_cents', coalesce((select -sum(amount_cents) from public.gift_card_events where merchant_id = p_merchant_id and type = 'redeem' and created_at >= v_month_start), 0),
      'used_month_count', (select count(*) from public.gift_card_events where merchant_id = p_merchant_id and type = 'redeem' and created_at >= v_month_start),
      'completed_count', (select count(*) from public.gift_cards where merchant_id = p_merchant_id and status = 'used'),
      'cancelled_count', (select count(*) from public.gift_cards where merchant_id = p_merchant_id and status = 'void')
    ),
    'cards', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', g.id, 'for_name', g.for_name, 'from_name', g.from_name,
        'amount_cents', g.amount_cents, 'balance_cents', g.balance_cents, 'status', g.status,
        'claim_code', case when g.status = 'unclaimed' then public.gift_format_code(g.claim_code) else null end,
        'code', public.gift_format_code(g.claim_code),
        'holder_name', case when u.id is null then null else trim(coalesce(u.first_name, '') || ' ' || coalesce(left(u.last_name, 1) || '.', '')) end,
        'email_to', g.email_to, 'email_send_at', g.email_send_at, 'email_sent_at', g.email_sent_at, 'email_last_error', g.email_last_error,
        'created_at', g.created_at, 'expires_at', g.expires_at
      ) order by g.created_at desc)
      from public.gift_cards g
      left join public.users u on u.id = g.claimed_by
      where g.merchant_id = p_merchant_id and g.status in ('unclaimed', 'active')
    ), '[]'::jsonb),
    'closed_cards', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id, 'for_name', c.for_name, 'from_name', c.from_name,
        'amount_cents', c.amount_cents, 'balance_cents', c.balance_cents, 'status', c.status,
        'code', public.gift_format_code(c.claim_code),
        'holder_name', case when u.id is null then null else trim(coalesce(u.first_name, '') || ' ' || coalesce(left(u.last_name, 1) || '.', '')) end,
        'void_reason', c.void_reason,
        'created_at', c.created_at, 'closed_at', c.closed_at
      ) order by c.closed_at desc)
      from (
        select g.*,
          coalesce(g.voided_at,
            (select max(e.created_at) from public.gift_card_events e where e.gift_card_id = g.id and e.type = 'redeem'),
            g.created_at) as closed_at
        from public.gift_cards g
        where g.merchant_id = p_merchant_id and g.status in ('used', 'void')
        order by closed_at desc
        limit 200
      ) c
      left join public.users u on u.id = c.claimed_by
    ), '[]'::jsonb),
    'events', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', e.id, 'type', e.type, 'amount_cents', e.amount_cents, 'balance_after_cents', e.balance_after_cents,
        'created_at', e.created_at, 'staff_name', s.name, 'card_id', e.gift_card_id,
        'for_name', g.for_name, 'from_name', g.from_name, 'card_status', g.status,
        'holder_name', case when u.id is null then null else trim(coalesce(u.first_name, '') || ' ' || coalesce(left(u.last_name, 1) || '.', '')) end
      ) order by e.created_at desc)
      from (select * from public.gift_card_events where merchant_id = p_merchant_id order by created_at desc limit 200) e
      join public.gift_cards g on g.id = e.gift_card_id
      left join public.staff s on s.id = e.staff_id
      left join public.users u on u.id = g.claimed_by
    ), '[]'::jsonb)
  );
end;
$$;
