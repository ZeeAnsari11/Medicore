import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Vendor, VendorSchema } from './schemas/vendor.schema';
import { VendorProduct, VendorProductSchema } from './schemas/vendor-product.schema';
import { Purchase, PurchaseSchema } from '../purchases/schemas/purchase.schema';
import { Product, ProductSchema } from '../products/schemas/product.schema';
import { AccountingModule } from '../accounting/accounting.module';
import { VendorsService } from './vendors.service';
import { VendorsController } from './vendors.controller';
import { VendorProductsController } from './vendor-products.controller';
import { ProductVendorsController } from './product-vendors.controller';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Vendor.name, schema: VendorSchema },
      { name: VendorProduct.name, schema: VendorProductSchema },
      { name: Product.name, schema: ProductSchema },
      { name: Purchase.name, schema: PurchaseSchema },
    ]),
    AccountingModule,
  ],
  providers: [VendorsService],
  controllers: [VendorsController, VendorProductsController, ProductVendorsController],
  exports: [VendorsService],
})
export class VendorsModule {}
