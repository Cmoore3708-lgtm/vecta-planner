# Offline front brake estimate replay

From the repository root, with the existing Node runtime:

```sh
node workers/repair-quotes/replay-public-estimate.mjs < tests/fixtures/repair-pricing/front-brakes.json
node --test tests/regression/public-repair-estimate.test.mjs
```

The checked-in envelope is fictional. The expected request is independent of
the worker result; change its request ID to replay a late reply to the same
vehicle and work. The replay clock is integer UTC milliseconds. Use only
synthetic or appropriately redacted fixtures outside the authorised provider
session. Never commit actual vehicle identifiers, trade data, or account
content.

The single supported operation in this draft is front discs and pads. A
positive estimate needs complete front-axle fitment, enough stock for two
discs and one pad set, one matching combined labour operation, and evidence
that the selected pad set needs no wear-warning sensor or includes the
required sensor. Each selected SKU also needs positive confirmation of no
exchange deposit and no unavoidable extra customer costs. A blank/default
zero deposit is not confirmation. A separate sensor, positive exchange
deposit or unresolved additional cost goes to review under this pilot.

The output is either a provisional total in GBP including VAT with its
evidence expiry, or `{"status":"review_required"}` without a price or any
provider data. Replay failures do not prevent a booking: no part of this
contract is connected to the website, a booking action, the existing workshop
calculator, or a public endpoint.

Before activation, confirm the real GSF and Haynes evidence with their
authenticated read-only sessions, agree the customer-specific labour and
charges policy, and bind the worker result to a current server-owned request.
The source labels in the fixture do not authenticate data. Never let a booking
form supply provider evidence or replay time. Reject results that expire before
display, including cached or late responses for superseded requests.
