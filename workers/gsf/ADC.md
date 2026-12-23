# ADC catalogue lookup

Run from the workers/gsf directory with its locked dependencies installed (npm ci). Requires Windows, Microsoft Edge and Node 22 or newer. First run `node adc-lookup.mjs --login` and sign into ADC in the dedicated Edge window. The profile is stored under the current Windows user's LocalAppData/VectaADC. Do not copy the profile between garages.

Run `node adc-lookup.mjs FV65JTY "oil filter"`. JSON on stdout contains supplier, registration, vehicle, checked time, elapsed milliseconds and candidate offers. Other requests include air, fuel and cabin filters, engine oil, front or rear brake pads, alternator, starter motor and front or rear coil spring. An unsupported request or failed lookup exits with a nonzero status. The command runs once per request.

For comparisons, present ADC first as Vecta's delivery preference. Check fitment qualifications, axle, oil specification and quantity before choosing a part. The website's displayed price is in pence and VAT basis is unknown. Compare net delivered prices only after confirming VAT, quantities, carriage and availability. The catalogue may show stock without an ETA. Keep both figures separate. This worker neither places orders nor publishes customer quotes.
