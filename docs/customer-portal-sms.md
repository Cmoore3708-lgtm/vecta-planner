# Booking-only security codes by text

The customer enters their registration and booking mobile number. A code opens
only the selected current booking. It does not sign the customer into an email
account, open My Cars, or let them redeem rewards. Email still works unchanged.
A customer with no email address does not need to create one to view the booking.

## Activation (authorised account owner only)

1. Approve the provider's fees and use a dedicated Vecta Twilio Verify service.
   Set the service to six-digit SMS codes, 10-minute expiry, Fraud Guard on,
   and allow the UK only. Create a service rate-limit key with unique name
   `ip` and a bucket of at most five sends per ten minutes. Keep the service
   dedicated to this portal, not other logins or payment verification.
2. Configure restricted Verify credentials in Production only:
   `TWILIO_ACCOUNT_SID`, `TWILIO_VERIFY_API_KEY`,
   `TWILIO_VERIFY_API_SECRET` and `TWILIO_VERIFY_SERVICE_SID`. Do not paste
   credentials into chat, code, or build logs. Keep the feature off until tested.
3. Obtain permission for a controlled live test to an opted-in test handset on
   a disposable no-email booking. Verify delivery, invalid code, correct code,
   expiry, refusal to view a different booking, repeat opening, and existing
   email sign-in. Never use a customer booking for release smoke tests.
4. The switch is `VECTA_SMS_BOOKING_ENABLED=1`; when absent, the UI entry stays
   hidden and send/check actions fail closed. Preview/Test never send real SMS.
   To roll back, disable the switch and redeploy the known stable build. Existing
   email and historical paperwork are unaffected.
