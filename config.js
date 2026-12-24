/**
 * Public, non-secret frontend settings.
 * GitHub Pages cannot deliver email or authorize users.
 * Set invitationEndpoint only after the real, authenticated backend is ready.
 * The backend must return {"deliveryStatus":"sent"} only after confirmed dispatch.
 * Never place a service role key, email password or SMTP credentials here.
 */
window.DASHMIZE_CONFIG = Object.freeze({
  invitationEndpoint: ''
});
