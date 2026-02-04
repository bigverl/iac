import * as pulumi from "@pulumi/pulumi";
import * as aws from "@pulumi/aws";

const config = new pulumi.Config();

// =======================================
// # VPC, subnets, routing, NAT gateway
// =======================================

// VPC
const vpc = new aws.ec2.Vpc("vpc", {
    cidrBlock: "10.0.0.0/16",
    enableDnsHostnames: true,
    enableDnsSupport: true,
    tags: {
        Name: "vpc"
    },
});


// Subnets

// Public subnets (2 across different AZs) (for ALB, NAT Gateway)
// CIDR: 10.0.1.0/24, 10.0.2.0/24
const publicSubnet1 = new aws.ec2.Subnet("public-subnet-1", {
    vpcId: vpc.id,
    availabilityZone: "us-east-1a",
    cidrBlock: "10.0.1.0/24",
    tags: {
        Name: "public-subnet-1",
    },
});

const publicSubnet2 = new aws.ec2.Subnet("public-subnet-2", {
    vpcId: vpc.id,
    availabilityZone: "us-east-1b",
    cidrBlock: "10.0.2.0/24",
    tags: {
        Name: "public-subnet-2",
    },
});

// Private subnets (2 across different AZs) (For ECS tasks, RDS)
// CIDR: 10.0.20.0/24, 10.0.21.0/24
const privateSubnet1 = new aws.ec2.Subnet("private-subnet-1", {
    vpcId: vpc.id,
    cidrBlock: "10.0.20.0/24",
    availabilityZone: "us-east-1a",
    tags: {
        Name: "private-subnet-1",
    },
});

const privateSubnet2 = new aws.ec2.Subnet("private-subnet-2", {
    vpcId: vpc.id,
    cidrBlock: "10.0.21.0/24",
    availabilityZone: "us-east-1b",
    tags: {
        Name: "private-subnet-2",
    },
});

// Internet Gateway
const igw = new aws.ec2.InternetGateway("igw", {
    vpcId: vpc.id,
    tags: {
        Name: "igw",
    },
});

// Elastic IP
const natEip = new aws.ec2.Eip("nat-eip", {
    domain: "vpc",
    tags: {
        Name: "nat-eip",
    },
});

// NAT Gateway
const nat = new aws.ec2.NatGateway("nat", {
    allocationId: natEip.id,
    subnetId: publicSubnet1.id,
    tags: {
        Name: "nat",
    },
}, {
    dependsOn: [igw],
});

// Route Tables
const igwRouteTable = new aws.ec2.RouteTable("igw-route-table", {
    vpcId: vpc.id,
    routes: [
        {
            cidrBlock: "0.0.0.0/0",
            gatewayId: igw.id,
        }
    ],
    tags: {
        Name: "igw-route-table",
    },
});

const natRouteTable = new aws.ec2.RouteTable("nat-route-table", {
    vpcId: vpc.id,
    routes: [
        {
            cidrBlock: "0.0.0.0/0",
            natGatewayId: nat.id,
        }
    ],
    tags: {
        Name: "nat-route-table",
    },
});

// Route table associations
const igwRouteTableAssociation1 = new aws.ec2.RouteTableAssociation("igw-route-table-association-1", {
    subnetId: publicSubnet1.id,
    routeTableId: igwRouteTable.id,
});

const igwRouteTableAssociation2 = new aws.ec2.RouteTableAssociation("igw-route-table-association-2", {
    subnetId: publicSubnet2.id,
    routeTableId: igwRouteTable.id,
});


const natRouteTableAssociation1 = new aws.ec2.RouteTableAssociation("nat-route-table-association-1", {
    subnetId: privateSubnet1.id,
    routeTableId: natRouteTable.id,
});

const natRouteTableAssociation2 = new aws.ec2.RouteTableAssociation("nat-route-table-association-2", {
    subnetId: privateSubnet2.id,
    routeTableId: natRouteTable.id,
});

// ===============================================
// # ECS Cluster and Cloudwatch
// ===============================================

// ECS Cluster
const ecsCluster = new aws.ecs.Cluster("ecs-cluster", {
    name: "pokefinder-cluster",
    settings: [{
        name: "containerInsights",
        value: "enabled",
    }],
});

// CloudWatch Log Group
const logGroup = new aws.cloudwatch.LogGroup("ecs-log-group", {
    name: "log-group",
    retentionInDays: 7,

});


// ===============================================
// # Phase 4: IAM Roles
// ===============================================

// Task Execution Role - What ECS needs to run your containers
const taskExecutionRole = new aws.iam.Role("task-execution-role", {
    name: "task-execution-role",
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
        Name: "task-execution-role",
    },
});

// Attach AWS managed policy for ECS task execution
const taskExecutionPolicyAttachment = new aws.iam.RolePolicyAttachment("task-execution-policy-attachment", {
    role: taskExecutionRole.name,
    policyArn: "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy",
});


// ===================
// # Exports
// ====================
export {
    vpc,
    publicSubnet1,
    publicSubnet2,
    privateSubnet1,
    privateSubnet2,
    igw,
    igwRouteTable,
    ecsCluster,
    logGroup,
    taskExecutionRole
}