-- Safe baseline configuration only: no synthetic customer, partner, payment,
-- fare, or transaction records are created. Never reset rates changed by admins.
insert into public.commission_rules (ride_type, rate_basis_points)
values ('motorcycle', 800), ('car', 1000)
on conflict (ride_type) do nothing;
