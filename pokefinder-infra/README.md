# pokefinder-infra

Shared infrastructure for the pokefinder project. Managed with Pulumi

## What it provisions

- VPC 
- 2 public subnets (us-east-1a, us-east-1b) for ALB and NAT gateway
- 2 private subnets (us-east-1a, us-east-1b) for ECS tasks and RDS
- Internet gateway, NAT gateway, and associated route tables
- ECS cluster
- CloudWatch log group
- ECS task execution IAM role

## Usage

```bash
pulumi up        # deploy
pulumi preview   # dry run
pulumi destroy   # tear down
```