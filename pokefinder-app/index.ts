import * as pulumi from "@pulumi/pulumi";
import * as aws from "@pulumi/aws";

// reference shared infra stack
const infraStack = new pulumi.StackReference("virb/pokefinder-infra/dev")

// get shared resources from infra stack
const vpcId = infraStack.getOutput("vpc").apply((v: any) => v.id)
const publicSubnet1Id = infraStack.getOutput("publicSubnet1").apply((s: any) => s.id)
const publicSubnet2Id = infraStack.getOutput("publicSubnet2").apply((s: any) => s.id)
const privateSubnet1Id = infraStack.getOutput("privateSubnet1").apply((s: any) => s.id)
const privateSubnet2Id = infraStack.getOutput("privateSubnet2").apply((s: any) => s.id)
const ecsClusterArn = infraStack.getOutput("ecsCluster").apply((c: any) => c.arn)
const logGroupName = infraStack.getOutput("logGroup").apply((lg: any) => lg.name)
const taskExecutionRoleArn = infraStack.getOutput("taskExecutionRole").apply((r: any) => r.arn)

// get config
const config = new pulumi.Config()
const awsConfig = new pulumi.Config("aws")
const awsRegion = awsConfig.require("region")

// // Frontend environment variable config (static values from Pulumi config)
const frontendEnvConfig = config.requireObject<Record<string, any>>("frontendEnv");


// frontend
const frontendPort = config.requireNumber("frontendPort")
const frontendImage = config.require("frontendImage")

// backend
const backendPort = config.requireNumber("backendPort")
const backendImage = config.require("backendImage")

// db
const postgresPort = config.requireNumber("postgresPort")
const postgresUsername = config.require("postgresUsername")
const postgresPassword = config.require("postgresPassword")

// ==========================
// # Security Groups
// ============================


// ALB
    // SG
const albSg = new aws.ec2.SecurityGroup("alb-sg", {
    name: "alb-sg",
    description: "sg for alb",
    vpcId: vpcId,
    tags: {
        Name: "alb-sg",
    },
});

    // Ingress Rule -> Inbound: Port 80 from 0.0.0.0/0 (HTTP)
const ingressAlb = new aws.vpc.SecurityGroupIngressRule("ingress-alb", {
    securityGroupId: albSg.id,          // Target: add rule to alb SG
    cidrIpv4: "0.0.0.0/0",                  // source 
    fromPort: 80,                            // start allowed port range
    toPort: 80,                              // end allowed port range
    ipProtocol: "tcp",
});

    // Egress Rule -> Outbound: All traffic
    const egressAlb = new aws.vpc.SecurityGroupEgressRule("egress-alb", {
    securityGroupId: albSg.id,
    cidrIpv4: "0.0.0.0/0", 
    ipProtocol: "-1",
});
    

// Frontend
    // SG
const frontendSg = new aws.ec2.SecurityGroup("frontend-sg", {
    name: "frontend-sg",
    description: "sg for frontend",
    vpcId: vpcId,
    tags: {
        Name: "frontend-sg",
    },
});

    // Ingress Rule -> Inbound: Port 8000 (or frontend port) from ALB security group
const ingressFrontend = new aws.vpc.SecurityGroupIngressRule("ingress-frontend", {
    securityGroupId: frontendSg.id,          // Target: add rule to frontend SG
    referencedSecurityGroupId: albSg.id,
    fromPort: frontendPort,                            // start allowed port range
    toPort: frontendPort,                              // end allowed port range
    ipProtocol: "tcp",
});


    // Egress Rule -> Outbound: All traffic
const egressFrontend = new aws.vpc.SecurityGroupEgressRule("egress-frontend", {
    securityGroupId: frontendSg.id,
    cidrIpv4: "0.0.0.0/0", 
    ipProtocol: "-1",
});
    

// Backend
    // SG
const backendSg = new aws.ec2.SecurityGroup("backend-sg", {
    name: "backend-sg",
    description: "sg for backend",
    vpcId: vpcId,
    tags: {
        Name: "backend-sg",
    },
});

    // Ingress Rule -> Port 8000 from frontend
const ingressBackend = new aws.vpc.SecurityGroupIngressRule("ingress-backend", {
    securityGroupId: backendSg.id,          
    referencedSecurityGroupId: frontendSg.id,
    fromPort: backendPort,                            // start allowed port range
    toPort: backendPort,                              // end allowed port range
    ipProtocol: "tcp",
});

    // Egress Rule -> Outbound: All traffic
const egressBackend = new aws.vpc.SecurityGroupEgressRule("egress-backend", {
    securityGroupId: backendSg.id,
    cidrIpv4: "0.0.0.0/0", 
    ipProtocol: "-1",
});


// RDS
    // SG
const rdsSg = new aws.ec2.SecurityGroup("rds-sg", {
    name: "rds-sg",
    description: "sg for rds",
    vpcId: vpcId,
    tags: {
        Name: "rds-sg",
    },
});

    // Ingress Rule -> Inbound: Port 5432 (Postgres) from backend
const ingressRds = new aws.vpc.SecurityGroupIngressRule("ingress-rds", {
    securityGroupId: rdsSg.id,          // Target: add rule to postgres SG
    referencedSecurityGroupId: backendSg.id,
    fromPort: postgresPort,                            // start allowed port range
    toPort: postgresPort,                              // end allowed port range
    ipProtocol: "tcp",
});



// ===============
// #  ALB
// ================

// Application Load Balancer
const alb = new aws.lb.LoadBalancer("alb", {
    name: "ecs-alb",
    internal: false,
    loadBalancerType: "application",
    securityGroups: [albSg.id],
    subnets: [publicSubnet1Id, publicSubnet2Id],
    tags: {
        Environment: "app-test",
    },
});

// Target Group
const targetGroup = new aws.lb.TargetGroup("target-group", {
    name: "target-group",
    port: frontendPort,
    protocol: "HTTP",
    targetType: "ip",
    vpcId: vpcId,
    healthCheck: {
        enabled: true,
        healthyThreshold: 2,
        interval: 30,
        path: "/",
        timeout: 5,
        unhealthyThreshold: 2,
    },
});

// Listener
const listener = new aws.lb.Listener("listener", {
    loadBalancerArn: alb.arn,
    port: 80,
    protocol: "HTTP",
    defaultActions: [{
        type: "forward",
        targetGroupArn: targetGroup.arn
    }],
});

// ===============
// # App Stack
// ===============
// Service discovery
const namespace = new aws.servicediscovery.PrivateDnsNamespace("namespace", {
    name: "pokefinderapp.local",
    vpc: vpcId,
    description: "Private DNS namespace for ECS service discovery",
});

// =========
// # Frontend
// ========

const frontendTaskRole = new aws.iam.Role("frontend-task-role", {
    name: "frontend-task-role",
    assumeRolePolicy: JSON.stringify({
        Version: "2012-10-17",
        Statement: [{
            Effect: "Allow",
            Principal: {
                Service: "ecs-tasks.amazonaws.com"
            },
            Action: "sts:AssumeRole"
        }]
    }),
    tags: {
        Name: "frontend-task-role",
    },
});

const frontendTaskDefinition = new aws.ecs.TaskDefinition("frontend-task-definition", {
    family: "ecs-frontend",
    cpu: "256",
    executionRoleArn: taskExecutionRoleArn,
    memory: "512",
    networkMode: "awsvpc",
    requiresCompatibilities: ["FARGATE"],
    taskRoleArn: frontendTaskRole.arn,
    containerDefinitions: pulumi.all([logGroupName, alb.dnsName]).apply(([logGroup, albUrl]) => {
        // Build environment variables from config and inject dynamic ALB URL
        const envVars = Object.entries(frontendEnvConfig).map(([name, value]) => ({
            name,
            value: value === "albUrl" ? `http://${albUrl}` : String(value)
        }));

        return JSON.stringify([{
            name: "frontend",
            image: frontendImage,
            portMappings: [{
                containerPort: frontendPort,
                protocol: "tcp"
            }],
            environment: envVars,
            logConfiguration: {
                logDriver: "awslogs",
                options: {
                    "awslogs-group": logGroup,
                    "awslogs-region": awsRegion,
                    "awslogs-stream-prefix": "frontend"
                }
            }
        }]);
    })
})

const frontendService = new aws.ecs.Service("frontend-service", {
    name: "frontend-service",
    cluster: ecsClusterArn,
    taskDefinition: frontendTaskDefinition.arn,
    desiredCount: 2,
    launchType: "FARGATE",
    networkConfiguration: {
        subnets: [privateSubnet1Id, privateSubnet2Id],
        securityGroups: [frontendSg.id],
    },
    loadBalancers: [{
        targetGroupArn: targetGroup.arn,
        containerName: "frontend",
        containerPort: frontendPort,
    }],
    healthCheckGracePeriodSeconds: 60
})

// ===============
// # RDS
// ================

// DB Subnet Group
    // Subnets: Private subnets from infra stack
const rdsSubnetGroup = new aws.rds.SubnetGroup("rds-subnet-group", {
    name: "rds-subnet-group",
    subnetIds: [
        privateSubnet1Id, privateSubnet2Id
    ],
    tags: {
        Name: "postgres subnet group for ecs project",
    },
});

const postgresRds = new aws.rds.Instance("postgres-rds", {
    allocatedStorage: 20,
    dbName: "postgres",
    engine: "postgres",
    engineVersion: "15",
    instanceClass: aws.rds.InstanceType.T3_Micro,
    username: postgresUsername,
    password: postgresPassword,
    dbSubnetGroupName: rdsSubnetGroup.name,
    parameterGroupName: "default.postgres15",
    skipFinalSnapshot: true,
    port: postgresPort,
    backupRetentionPeriod: 7,
    vpcSecurityGroupIds: [rdsSg.id]
});

// =======
// # Backend 
// =======

// Backend Task Role - What the backend container can access
const backendTaskRole = new aws.iam.Role("backend-task-role", {
    name: "backend-task-role",
    assumeRolePolicy: JSON.stringify({
        Version: "2012-10-17",
        Statement: [{
            Effect: "Allow",
            Principal: {
                Service: "ecs-tasks.amazonaws.com"
            },
            Action: "sts:AssumeRole"
        }]
    }),
    tags: {
        Name: "backend-task-role",
    },
});

// db seeding task definition
const rdsSeedTaskDefinition = new aws.ecs.TaskDefinition("rds-seed-task-definition", {
    family: "rds-seed",
    cpu: "256",
    executionRoleArn: taskExecutionRoleArn,
    memory: "512",
    networkMode: "awsvpc",
    requiresCompatibilities: ["FARGATE"],
    taskRoleArn: backendTaskRole.arn,
    containerDefinitions: pulumi.all([logGroupName, postgresRds.endpoint, postgresRds.dbName]).apply(([logGroup, dbEndpoint, dbName]) => JSON.stringify([{
        name: "backend",
        image: backendImage,
        portMappings: [{
            containerPort: backendPort,
            protocol: "tcp"
        }],
        environment: [
            { name: "DATABASE_URL", value: `postgresql+asyncpg://${postgresUsername}:${postgresPassword}@${dbEndpoint}/${dbName}` }
        ],
        command: ["sh", "-c", "uv run alembic upgrade head && uv run python ./scripts/seed_db.py"],
        logConfiguration: {
            logDriver: "awslogs",
            options: {
                "awslogs-group": logGroup,
                "awslogs-region": awsRegion,
                "awslogs-stream-prefix": "rds-seed"
            }
        }
    }]))
})
// CMD ["sh", "-c", "alembic upgrade head && python3 ./scripts/seed_db.py "] 



// service registry for service discovery
const backendServiceRegistry = new aws.servicediscovery.Service("backend-service-registry", {
    name: "backend",
    dnsConfig: {
        namespaceId: namespace.id,
        dnsRecords: [{
            ttl: 10,
            type: "A",
        }],
    },
});


// Backend task definition
const backendTaskDefinition = new aws.ecs.TaskDefinition("backend-task-definition", {
    family: "pokefinder-backend",
    cpu: "256",
    executionRoleArn: taskExecutionRoleArn,
    memory: "512",
    networkMode: "awsvpc",
    requiresCompatibilities: ["FARGATE"],
    taskRoleArn: backendTaskRole.arn,
    containerDefinitions: pulumi.all([logGroupName, postgresRds.endpoint, postgresRds.dbName]).apply(([logGroup, dbEndpoint, dbName]) => JSON.stringify([{
        name: "backend",
        image: backendImage,
        portMappings: [{
            containerPort: backendPort,
            protocol: "tcp"
        }],
        environment: [
            { name: "DATABASE_URL", value: `postgresql+asyncpg://${postgresUsername}:${postgresPassword}@${dbEndpoint}/${dbName}` }
        ],
        logConfiguration: {
            logDriver: "awslogs",
            options: {
                "awslogs-group": logGroup,
                "awslogs-region": awsRegion,
                "awslogs-stream-prefix": "backend"
            }
        }
    }]))
})

// Backend service definition
const backendService = new aws.ecs.Service("backend-service", {
    name: "backend-service",
    cluster: ecsClusterArn,
    taskDefinition: backendTaskDefinition.arn,
    desiredCount: 2,
    launchType: "FARGATE",
    networkConfiguration: {
        subnets: [privateSubnet1Id, privateSubnet2Id],
        securityGroups: [backendSg.id],
    },
    serviceRegistries: {
        registryArn: backendServiceRegistry.arn,
        containerName: "backend",
    },
})

// ==========
// # Outputs
// ==========

// sgs
export const albSgId = albSg.id
export const frontendSgId = frontendSg.id
export const backendSgId = backendSg.id
export const rdsSgId = rdsSg.id

// rds
export const rdsEndpoint = postgresRds.endpoint
export const rdsName = postgresRds.dbName
export const rdsUsername = postgresRds.username
export const rdsPassword = postgresRds.password
export const seedTaskArn = rdsSeedTaskDefinition.arn

// networking
export const albName = alb.name
export const albUrl = alb.dnsName
export const targetGroupArn = targetGroup.arn