# pokefinder-app

Application deployment for the pokefinder project. Managed with Pulumi

Depends on `pokefinder-infra` via for persistent shared resources.

## What it provisions

- Security groups
- Application load balancer, target group, listener
- Frontend ECS Fargate service
- Backend ECS Fargate service with service discovery
- RDS Postgres instance
- DB seed task definition

## Usage

```bash
pulumi up        # deploy
pulumi preview   # dry run
pulumi destroy   # tear down
```
