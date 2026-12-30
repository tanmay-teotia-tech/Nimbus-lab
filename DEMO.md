# Demo and viva guide

## 2–3 minute recording script

0:00–0:20 — Introduce NimbusLab as a simulated IaaS console for lab classes. Show the host dashboard and explain the four hosts.

0:20–0:45 — Sign in as Atlas. Create a 4 vCPU, 8 GB Ubuntu VM. Open Virtual machines to show its host and running status.

0:45–1:05 — Stop the VM and show the released resources. Open Billing. Explain that the bill uses the elapsed running periods. Restart the VM.

1:05–1:30 — Sign in as admin. Migrate the VM to a different host with enough room. Show the migration event and change the placement policy.

1:30–1:50 — Show consolidation and the estimated watts saved. Explain that the estimate uses simulated power values.

1:50–2:10 — Sign in as Orbit and show the separate VM list and bill. Open /health and explain the commit field.

2:10–2:25 — Show the architecture diagram and explain the persistent PostgreSQL database.

Record your own walkthrough and upload it with view access. Use the actual deployed URL for the final recording.

## Viva questions

- What is virtualisation? The hypervisor abstracts physical resources into VMs. This project models its capacity and placement decisions.
- Why 24 vCPU? 16 physical cores multiplied by 1.5 gives 24 virtual cores.
- Why is RAM limited? The brief forbids memory overcommit, so each running VM reserves its full requested RAM.
- How does Best-Fit work? Filter hosts that fit both resources, then minimise the sum of remaining CPU and RAM fractions.
- What happens on restart? Try the previous host, then place on another eligible host or return a capacity reason.
- How is billing calculated? Match start events with stop or termination events and sum duration in hours times the resource rate.
- How is state preserved? PostgreSQL holds all durable state. The application can restart and reconnect.
- What would you change live? Edit a rate in src/config.js, run tests and redeploy only if the event rules permit it.
