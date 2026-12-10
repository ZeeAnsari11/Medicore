import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Customer, CustomerSchema } from './schemas/customer.schema';
import { Branch, BranchSchema } from '../branches/schemas/branch.schema';
import { Sale, SaleSchema } from '../sales/schemas/sale.schema';
import { CustomersService } from './customers.service';
import { CustomersController } from './customers.controller';
import { AccountingModule } from '../accounting/accounting.module';
import { SequenceModule } from '../../common/sequence/sequence.module';
import { LocationsModule } from '../locations/locations.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Customer.name, schema: CustomerSchema },
      { name: Branch.name, schema: BranchSchema },
      { name: Sale.name, schema: SaleSchema },
    ]),
    AccountingModule,
    LocationsModule,
    SequenceModule,
  ],
  providers: [CustomersService],
  controllers: [CustomersController],
  exports: [CustomersService],
})
export class CustomersModule {}
