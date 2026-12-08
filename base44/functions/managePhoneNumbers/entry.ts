import { createClientFromRequest } from 'npm:@base44/sdk@0.8.25';

// Manages the shop's phone number rows and their employee assignments.
// TwilioPhoneNumber is the legacy name for the number table that Telnyx now uses;
// numbers themselves are provisioned on the Telnyx side, not here.
Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    if (!['admin', 'owner'].includes(user.role)) {
      return Response.json({ error: 'Forbidden' }, { status: 403 });
    }

    const body = await req.json();
    const { action } = body;

    if (action === 'assignNumber') {
      const { number_id, employee_id, employee_name } = body;
      if (!number_id) return Response.json({ error: 'number_id required' }, { status: 400 });

      const updated = await base44.asServiceRole.entities.TwilioPhoneNumber.update(number_id, {
        assigned_employee_id: employee_id || null,
        assigned_employee_name: employee_name || null,
      });

      // Also update employee record if assigning
      if (employee_id) {
        const numbers = await base44.asServiceRole.entities.TwilioPhoneNumber.filter({ id: number_id });
        const num = numbers[0];
        if (num) {
          await base44.asServiceRole.entities.Employee.update(employee_id, {
            assigned_sms_number: num.phone_number,
          });
        }
      }

      // If unassigning, clear from employee too
      if (!employee_id) {
        const numbers = await base44.asServiceRole.entities.TwilioPhoneNumber.filter({ id: number_id });
        const num = numbers[0];
        if (num?.assigned_employee_id) {
          await base44.asServiceRole.entities.Employee.update(num.assigned_employee_id, {
            assigned_sms_number: null,
          });
        }
      }

      return Response.json({ ok: true, record: updated });
    }

    if (action === 'removeNumber') {
      const { number_id } = body;
      if (!number_id) return Response.json({ error: 'number_id required' }, { status: 400 });

      // Clear employee assignment if any
      const numbers = await base44.asServiceRole.entities.TwilioPhoneNumber.filter({ id: number_id });
      const num = numbers[0];
      if (num?.assigned_employee_id) {
        await base44.asServiceRole.entities.Employee.update(num.assigned_employee_id, {
          assigned_sms_number: null,
        });
      }

      await base44.asServiceRole.entities.TwilioPhoneNumber.delete(number_id);
      return Response.json({ ok: true });
    }

    return Response.json({ error: 'Unknown action' }, { status: 400 });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});