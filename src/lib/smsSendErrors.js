// Friendly copy for the reasons sendSms declines to send.
export function smsFailureMessage(reason) {
  switch (reason) {
    case "comms_not_active":
      return "Texting isn't active for this shop yet. Finish texting setup in Settings.";
    case "opted_out":
      return "This number has opted out of text messages.";
    case "no_sending_number":
      return "No sending number is set up for this shop.";
    case "invalid 'to' number":
      return "That phone number doesn't look valid.";
    default:
      return reason || "Text message failed to send.";
  }
}