import { NextRequest, NextResponse } from 'next/server';
import mongoose from 'mongoose';
import connectToDatabase from '@/lib/db';
import Customer from '@/models/Customer';
import Order from '@/models/Order';
import {
  formatActorLabel,
  requireAdminPermission,
  unauthenticatedResponse,
} from '@/lib/authCheck';
import { recordAdminAudit } from '@/lib/adminAudit';
import { manualAdjustCustomerPoints } from '@/lib/loyalty/loyaltyEngine';

export const dynamic = 'force-dynamic';

function encodeCursor(createdAt: Date | string, id: string): string {
  return Buffer.from(
    JSON.stringify({ c: new Date(createdAt).toISOString(), i: id }),
    'utf8'
  ).toString('base64url');
}

function decodeCursor(raw?: string | null): { createdAt: Date; id: mongoose.Types.ObjectId } | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    if (!parsed?.c || !parsed?.i || !mongoose.Types.ObjectId.isValid(parsed.i)) return null;
    const d = new Date(parsed.c);
    if (Number.isNaN(d.getTime())) return null;
    return { createdAt: d, id: new mongoose.Types.ObjectId(parsed.i) };
  } catch {
    return null;
  }
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export async function GET(req: NextRequest) {
  const auth = await requireAdminPermission(req, { module: 'customers' });
  if (!auth?.ok) return auth?.response ?? unauthenticatedResponse();

  try {
    await connectToDatabase();

    const { searchParams } = new URL(req.url);
    const search = searchParams.get('search')?.trim() || '';
    const status = (searchParams.get('status') || 'ALL').toUpperCase();
    const state = (searchParams.get('state') || 'ALL').toUpperCase();
    const sortBy = (searchParams.get('sort') || 'NEWEST').toUpperCase();
    const exportAll = searchParams.get('export') === 'all';
    const rawLimit = Number(searchParams.get('limit') || '25');
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(Math.floor(rawLimit), 1), 100) : 25;
    const rawPage = Number(searchParams.get('page') || '0');
    const page = Number.isFinite(rawPage) && rawPage > 0 ? Math.floor(rawPage) : 0;
    const cursorObj = sortBy === 'NEWEST' ? decodeCursor(searchParams.get('cursor')) : null;

    // Build filter query
    const filter: Record<string, any> = {};
    if (status === 'ACTIVE') filter.isActive = { $ne: false };
    else if (status === 'SUSPENDED') filter.isActive = false;
    if (state && state !== 'ALL') filter.state = state;

    if (search) {
      const rx = new RegExp(escapeRegex(search), 'i');
      filter.$or = [
        { name: rx },
        { email: rx },
        { phone: rx },
        { city: rx },
        { district: rx },
        { state: rx },
        { zipCode: rx },
      ];
    }

    // Total matching filter (before cursor/page slice)
    const filteredTotal = await Customer.countDocuments(filter);

    let rawCustomers: any[] = [];
    let hasNext = false;
    let pageMode: 'cursor' | 'page' = 'cursor';

    if (sortBy === 'ORDERS_DESC' || sortBy === 'SPENT_DESC') {
      // Server-side aggregation across ALL matching customers so Most Orders / Highest Spend
      // return the true top customers, never just the 25 newest registrations.
      pageMode = 'page';
      const primarySort: Record<string, 1 | -1> =
        sortBy === 'ORDERS_DESC'
          ? { _totalOrders: -1, _totalSpent: -1, createdAt: -1, _id: -1 }
          : { _totalSpent: -1, _totalOrders: -1, createdAt: -1, _id: -1 };

      const pipeline: any[] = [
        { $match: filter },
        {
          $addFields: {
            _cidStr: { $toString: '$_id' },
            _emailLower: { $toLower: { $ifNull: ['$email', ''] } },
          },
        },
        {
          $lookup: {
            from: 'orders',
            let: { cid: '$_cidStr', em: '$_emailLower' },
            pipeline: [
              {
                $match: {
                  $expr: {
                    $and: [
                      { $ne: ['$status', 'Cancelled'] },
                      {
                        $or: [
                          { $eq: ['$customerId', '$$cid'] },
                          { $eq: [{ $toLower: { $ifNull: ['$customerEmail', ''] } }, '$$em'] },
                        ],
                      },
                    ],
                  },
                },
              },
              { $project: { totalAmount: 1 } },
            ],
            as: '_matchedOrders',
          },
        },
        {
          $addFields: {
            _totalOrders: { $size: '$_matchedOrders' },
            _totalSpent: { $sum: '$_matchedOrders.totalAmount' },
          },
        },
        { $sort: primarySort },
      ];

      if (!exportAll) {
        pipeline.push({ $skip: page * limit }, { $limit: limit + 1 });
      }
      pipeline.push({ $project: { _matchedOrders: 0, _cidStr: 0, _emailLower: 0 } });

      rawCustomers = await Customer.aggregate(pipeline);
      hasNext = !exportAll && rawCustomers.length > limit;
    } else if (sortBy === 'NAME_ASC') {
      pageMode = 'page';
      let query = Customer.find(filter)
        .collation({ locale: 'en', strength: 2 })
        .sort({ name: 1, _id: 1 });
      if (!exportAll) {
        query = query.skip(page * limit).limit(limit + 1);
      }
      rawCustomers = await query.lean();
      hasNext = !exportAll && rawCustomers.length > limit;
    } else {
      // NEWEST: O(1) keyset cursor pagination
      pageMode = 'cursor';
      const pageFilter: Record<string, any> = cursorObj
        ? {
            $and: [
              filter,
              {
                $or: [
                  { createdAt: { $lt: cursorObj.createdAt } },
                  { createdAt: cursorObj.createdAt, _id: { $lt: cursorObj.id } },
                ],
              },
            ],
          }
        : filter;

      let query = Customer.find(pageFilter).sort({ createdAt: -1, _id: -1 });
      if (!exportAll) {
        if (cursorObj) {
          query = query.limit(limit + 1);
        } else if (page > 0) {
          query = query.skip(page * limit).limit(limit + 1);
        } else {
          query = query.limit(limit + 1);
        }
      }
      rawCustomers = await query.lean();
      hasNext = !exportAll && rawCustomers.length > limit;
    }

    const pageCustomers = hasNext ? rawCustomers.slice(0, limit) : rawCustomers;

    // Fetch ONLY orders belonging to this page's customers using indexed fields
    const pageIds = pageCustomers.map((c: any) => c._id.toString());
    const pageEmails = pageCustomers
      .map((c: any) => (c.email || '').toLowerCase().trim())
      .filter(Boolean);

    const relevantOrders =
      pageCustomers.length > 0
        ? await Order.find({
            $or: [
              { customerId: { $in: pageIds } },
              { customerEmail: { $in: pageEmails } },
            ],
          })
            .sort({ createdAt: -1 })
            .lean()
        : [];

    // Build O(1) lookup maps
    const ordersByCustomerId = new Map<string, any[]>();
    const ordersByEmail = new Map<string, any[]>();
    for (const ord of relevantOrders) {
      if (ord.customerId) {
        const k = ord.customerId.toString();
        const arr = ordersByCustomerId.get(k);
        if (arr) arr.push(ord);
        else ordersByCustomerId.set(k, [ord]);
      }
      if (ord.customerEmail) {
        const em = ord.customerEmail.toLowerCase().trim();
        const arr = ordersByEmail.get(em);
        if (arr) arr.push(ord);
        else ordersByEmail.set(em, [ord]);
      }
    }

    const mapped = pageCustomers.map((c: any) => {
      const custId = c._id ? c._id.toString() : '';
      const custEmail = (c.email || '').toLowerCase().trim();

      const seenOrderIds = new Set<string>();
      const userOrders: any[] = [];
      for (const ord of [
        ...(ordersByCustomerId.get(custId) || []),
        ...(ordersByEmail.get(custEmail) || []),
      ]) {
        const oid = ord._id?.toString() || ord.orderId;
        if (!seenOrderIds.has(oid)) {
          seenOrderIds.add(oid);
          userOrders.push(ord);
        }
      }
      userOrders.sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );

      const totalSpent = userOrders.reduce((sum: number, ord: any) => {
        if (String(ord.status).toUpperCase() === 'CANCELLED') return sum;
        return sum + (Number(ord.totalAmount) || 0);
      }, 0);

      return {
        _id: custId,
        name: c.name,
        email: c.email,
        phone: c.phone,
        address: c.address || '',
        aptSuite: c.aptSuite || '',
        city: c.city || '',
        district: c.district || '',
        state: c.state || '',
        zipCode: c.zipCode || '',
        country: c.country || 'US',
        isActive: c.isActive !== false,
        role: c.role || 'CUSTOMER',
        createdAt: c.createdAt,
        updatedAt: c.updatedAt,
        pointsBalance: Number(c.pointsBalance) || 0,
        totalPointsEarned: Number(c.totalPointsEarned) || 0,
        totalPointsRedeemed: Number(c.totalPointsRedeemed) || 0,
        pointsHistory: Array.isArray(c.pointsHistory) ? c.pointsHistory : [],
        totalOrders: userOrders.length,
        totalSpent: Math.round(totalSpent * 100) / 100,
        lastOrderDate: userOrders.length > 0 ? userOrders[0].createdAt : null,
        orders: userOrders.map((ord: any) => ({
          _id: ord._id?.toString() || ord.orderId,
          orderId: ord.orderId,
          createdAt: ord.createdAt,
          totalAmount: ord.totalAmount,
          deliveryCharge: ord.deliveryCharge || 0,
          status: ord.status,
          paymentMethod: ord.paymentMethod,
          paymentStatus: ord.paymentStatus,
          deliveryAddress: ord.deliveryAddress || ord.streetAddress || '',
          district: ord.district || '',
          customerName: ord.customerName,
          customerPhone: ord.customerPhone,
          customerEmail: ord.customerEmail,
          pointsEarned: Number(ord.pointsEarned) || 0,
          pointsRedeemed: Number(ord.pointsRedeemed) || 0,
          pointsDiscount: Number(ord.pointsDiscount) || 0,
          items: Array.isArray(ord.items)
            ? ord.items.map((it: any) => ({
                productId: it.productId,
                name: it.name || it.title || 'Floral Item',
                price: Number(it.price) || 0,
                quantity: Number(it.quantity) || 1,
                image: it.image || '',
              }))
            : [],
        })),
      };
    });

    const lastRow: any = pageCustomers[pageCustomers.length - 1];
    const nextCursor =
      hasNext && lastRow && sortBy === 'NEWEST'
        ? encodeCursor(lastRow.createdAt, lastRow._id.toString())
        : null;

    // Fast global KPI stats via MongoDB aggregation (no full collection fetch into JS)
    const [totalCustomers, activeCustomers, pointsAgg, orderAgg] = await Promise.all([
      Customer.countDocuments({}),
      Customer.countDocuments({ isActive: { $ne: false } }),
      Customer.aggregate([
        {
          $group: {
            _id: null,
            totalPointsInCirculation: { $sum: { $ifNull: ['$pointsBalance', 0] } },
            totalPointsRedeemedAll: { $sum: { $ifNull: ['$totalPointsRedeemed', 0] } },
          },
        },
      ]),
      Order.aggregate([
        { $match: { status: { $ne: 'Cancelled' } } },
        {
          $group: {
            _id: null,
            totalOrders: { $sum: 1 },
            totalRevenue: { $sum: { $ifNull: ['$totalAmount', 0] } },
          },
        },
      ]),
    ]);

    return NextResponse.json({
      success: true,
      data: mapped,
      pagination: {
        limit,
        page,
        total: filteredTotal,
        hasNext,
        nextCursor,
        mode: pageMode,
      },
      stats: {
        totalCustomers,
        activeCustomers,
        totalOrders: orderAgg[0]?.totalOrders || 0,
        totalRevenue: Math.round((orderAgg[0]?.totalRevenue || 0) * 100) / 100,
        totalPointsInCirculation: pointsAgg[0]?.totalPointsInCirculation || 0,
        totalPointsRedeemedAll: pointsAgg[0]?.totalPointsRedeemedAll || 0,
      },
    });
  } catch (error: any) {
    console.error('Error fetching admin customers:', error);
    return NextResponse.json(
      { success: false, message: error.message || 'Failed to fetch customer data.' },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const auth = await requireAdminPermission(req, { module: 'customers' });
  if (!auth?.ok) return auth?.response ?? unauthenticatedResponse();
  const actorLabel = formatActorLabel(auth.actor);

  try {
    await connectToDatabase();
    const body = await req.json();
    const { customerId, isActive, name, phone, address, aptSuite, city, district, state, zipCode } = body;

    if (!customerId) {
      return NextResponse.json({ success: false, message: 'Customer ID is required.' }, { status: 400 });
    }

    // Support manual loyalty points adjustment (actor stamped exclusively from verified session)
    if (body.action === 'adjust_points') {
      const { pointsAdjustment, reason } = body;
      const numAdjustment = Number(pointsAdjustment);
      if (isNaN(numAdjustment) || numAdjustment === 0) {
        return NextResponse.json({ success: false, message: 'Valid non-zero points adjustment is required.' }, { status: 400 });
      }
      const result = await manualAdjustCustomerPoints(
        customerId,
        numAdjustment,
        reason || 'Admin manual balance adjustment',
        actorLabel
      );
      if (!result.success) {
        return NextResponse.json({ success: false, message: result.message }, { status: 400 });
      }
      await recordAdminAudit({
        req,
        actor: auth.actor,
        action: 'customer.points_adjusted',
        module: 'customers',
        targetId: customerId,
        summary: `Adjusted loyalty points by ${numAdjustment} (balance: ${result.newBalance})`,
      });
      return NextResponse.json({
        success: true,
        message: result.message,
        newBalance: result.newBalance,
      });
    }

    const updateFields: any = {};
    if (typeof isActive === 'boolean') updateFields.isActive = isActive;
    if (name) updateFields.name = name.trim();
    if (phone) updateFields.phone = phone.trim();
    if (address !== undefined) updateFields.address = address.trim();
    if (aptSuite !== undefined) updateFields.aptSuite = aptSuite.trim();
    if (city !== undefined) updateFields.city = city.trim();
    if (district !== undefined) updateFields.district = district.trim();
    if (state !== undefined) updateFields.state = state.trim();
    if (zipCode !== undefined) updateFields.zipCode = zipCode.trim();

    const updated = await Customer.findByIdAndUpdate(customerId, updateFields, { new: true }).lean();
    if (!updated) {
      return NextResponse.json({ success: false, message: 'Customer not found.' }, { status: 404 });
    }

    await recordAdminAudit({
      req,
      actor: auth.actor,
      action: 'customer.updated',
      module: 'customers',
      targetId: customerId,
      summary: `Updated customer account ${updated.email || customerId}`,
    });

    return NextResponse.json({
      success: true,
      message: 'Customer updated successfully.',
      customer: updated,
    });
  } catch (error: any) {
    console.error('Error updating customer:', error);
    return NextResponse.json({ success: false, message: error.message || 'Failed to update customer.' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requireAdminPermission(req, { module: 'customers' });
  if (!auth?.ok) return auth?.response ?? unauthenticatedResponse();

  try {
    await connectToDatabase();
    const { searchParams } = new URL(req.url);
    const customerId = searchParams.get('id');

    if (!customerId) {
      return NextResponse.json({ success: false, message: 'Customer ID required.' }, { status: 400 });
    }

    const deleted = await Customer.findByIdAndDelete(customerId);
    if (!deleted) {
      return NextResponse.json({ success: false, message: 'Customer not found.' }, { status: 404 });
    }

    await recordAdminAudit({
      req,
      actor: auth.actor,
      action: 'customer.deleted',
      module: 'customers',
      targetId: customerId,
      summary: `Deleted customer account ${deleted.email || customerId}`,
    });

    return NextResponse.json({ success: true, message: 'Customer account deleted.' });
  } catch (error: any) {
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}
