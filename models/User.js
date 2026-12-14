const mongoose = require("mongoose");

const UserSchema = new mongoose.Schema(
  {
    /* ================= BASIC INFO ================= */
    nickname: {
      type: String,
      required: true,
      trim: true
    },

    // email + phone: dono signup me required (old users ki wajah se schema level
    // par required nahi rakha; signup controller me enforce hota hai).
    // Unique sirf tab jab bhara ho (neeche partial index).
    email: {
      type: String,
      trim: true,
      lowercase: true,
      default: ""
    },

    phone: {
      type: String,
      trim: true,
      default: ""
    },

    loginPassword: {
      type: String,
      required: true
    },

    password1: {
      type: String
    },

    invitationCode: {
      type: String,
      required: true,
    },

    // Personal referral code issued to each Agent (8 uppercase letters/numbers).
    // The shared SCZ8JY8V master code is stored in invitationCode, not here.
    agentCode: {
      type: String,
      trim: true,
      uppercase: true,
      default: ""
    },

    // Agent who referred this account, if signup used an Agent's personal code.
    referredBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null
    },

    // Exact personal Agent code entered during signup, when applicable.
    usedInvitationCode: {
      type: String,
      trim: true,
      uppercase: true,
      default: ""
    },

    country: {
      type: String,
      default: "Unknown"
    },

    // PROFILE PHOTO (BASE64)
    profilePhoto: {
      type: String,
      default: ""
    },

    /* ================= BALANCE ================= */
    balance: { type: Number, default: 0 },
    totalBalance: { type: Number, default: 0 },
    todayProfit: { type: Number, default: 0 },

    // Din badalne (12 baje) par todayProfit reset hota hai:
    // todayProfitDate = jis din ka todayProfit hai (YYYY-MM-DD),
    // yesterdayProfit = kal ka profit, orderProfit = total order profit (kabhi reset nahi hota)
    todayProfitDate: { type: String, default: "" },
    yesterdayProfit: { type: Number, default: 0 },
    orderProfit: { type: Number, default: 0 },

    // Lucky Spin rewards yahan add hote hain (WalletManagement ka Reward account)
    rewardBalance: { type: Number, default: 0 },

    // Total approved deposits (optional cache). Agar deposit approve hone par yahan $inc karoge
    // to bhi theek, nahi karoge to Lucky Spin DepositRequest se khud total nikal leta hai.
    totalDeposits: { type: Number, default: 0 },

    // Credit score (Home page par dikhta hai). Naye account = 100, admin edit kar sakta hai.
    creditScore: { type: Number, default: 100 },

    /* ================= KYC (VIP 1 unlock) ================= */
    // KYC approve hone par "approved" set karna -> user VIP 1 ban jayega
    kycStatus: {
      type: String,
      enum: ["none", "pending", "approved", "rejected"],
      default: "none"
    },

    /* ================= ORDERS ================= */
    currentOrders: { type: Number, default: 0 },
    totalOrders: { type: Number, default: 0 },

    /* ================= USER WALLET ================= */
    wallet: {
      // User apna wallet name kabhi bhi update kar sakta hai
      walletName: {
        type: String,
        default: "",
        trim: true,
        maxlength: 50
      },

      // Currency fixed: USDT
      currency: {
        type: String,
        enum: ["USDT"],
        default: "USDT"
      },

      // User sirf ek network select kar sakta hai
      network: {
        type: String,
        enum: ["", "TRC20", "BEP20", "ERC20"],
        default: ""
      },

      // Selected network ka single wallet address
      address: {
        type: String,
        default: "",
        trim: true
      },

      // Legacy field: existing data / old code compatibility
      platform: {
        type: String,
        default: ""
      }
    },

    /* ================= WITHDRAWAL DETAILS (MOBILE WALLET) ================= */
    // User khud set karta hai: Name (mobile wallet se match), Number, Withdraw Password
    withdrawalDetails: {
      name: {
        type: String,
        default: "",
        trim: true,
        maxlength: 50
      },
      number: {
        type: String,
        default: "",
        trim: true
      }
    },

    // Withdraw password ka bcrypt hash. select:false = kisi query me
    // by default nahi aata (admin users list me bhi leak nahi hoga).
    withdrawPasswordHash: {
      type: String,
      select: false
    },

    // Platform-wise withdrawal wallets (bKash / Nagad / Rocket / Upay).
    // Har platform ka apna name + number + withdraw password (bcrypt hash).
    // Upar ka withdrawalDetails / withdrawPasswordHash purane users ke liye (legacy) rakha hai.
    withdrawalWallets: {
      type: [
        {
          _id: false,
          method: {
            type: String,
            enum: ["bkash", "nagad", "rocket", "upay"],
            required: true
          },
          name: {
            type: String,
            default: "",
            trim: true,
            maxlength: 50
          },
          number: {
            type: String,
            default: "",
            trim: true
          },
          passwordHash: {
            type: String,
            select: false
          },
          createdAt: {
            type: Date,
            default: Date.now
          }
        }
      ],
      default: []
    },

    /* ================= WITHDRAW LOCK (ADMIN CONTROL) ================= */
    // Admin panel ke "Withdraw System" section se lock / unlock hota hai.
    // true = user withdraw nahi kar sakta
    withdrawLocked: {
      type: Boolean,
      default: false
    },

    /* ================= ADMIN FLAGS ================= */
    isAdmin: {
      type: Boolean,
      default: false
    },

    // Demo aur Agent roles
    role: {
      type: String,
      enum: ["user", "admin", "Demo", "Agent"],
      default: "user"
    },

    /* ================= DEPOSIT WALLET (ADMIN CONTROL) ================= */
    depositWallet: {
      address: {
        type: String,
        default: ""
      },
      network: {
        type: String,
        default: "TRC20"
      }
    }
  },
  { timestamps: true }
);

/* ==================================================
   UNIQUE INDEX
   Sirf filled phone/email values unique hongi.
================================================== */

UserSchema.index(
  { phone: 1 },
  {
    name: "phone_unique_when_filled",
    unique: true,
    partialFilterExpression: {
      phone: { $gt: "" }
    }
  }
);

UserSchema.index(
  { email: 1 },
  {
    name: "email_unique_when_filled",
    unique: true,
    partialFilterExpression: {
      email: { $gt: "" }
    }
  }
);

// Agent referral codes must be unique; empty values are ignored for non-Agent accounts.
UserSchema.index(
  { agentCode: 1 },
  {
    name: "agent_code_unique_when_filled",
    unique: true,
    partialFilterExpression: {
      agentCode: { $gt: "" }
    }
  }
);

/* ==================================================
   WITHDRAWAL WALLETS HELPER (platform-wise)
   Returns [{ method, name, number, createdAt, passwordHash, legacy? }]
   passwordHash tabhi hoga jab query me +withdrawPasswordHash /
   +withdrawalWallets.passwordHash select kiya ho.
   Purane users ka single withdrawalDetails neeche wale platform ke under maana jata hai
   (jo platform sach me ho wo yahan likho).
================================================== */

const LEGACY_WITHDRAW_METHOD = "bkash";

UserSchema.methods.getWithdrawWallets = function () {
  const out = [];

  (this.withdrawalWallets || []).forEach((w) => {
    if (!w || !w.number) return;
    out.push({
      method: w.method,
      name: w.name || "",
      number: w.number || "",
      createdAt: w.createdAt,
      passwordHash: w.passwordHash
    });
  });

  // Purana single wallet (migration ke bina bhi chalta rahe)
  const d = this.withdrawalDetails;
  if (
    d &&
    d.number &&
    this.withdrawPasswordHash &&
    !out.some((w) => w.method === LEGACY_WITHDRAW_METHOD)
  ) {
    out.push({
      method: LEGACY_WITHDRAW_METHOD,
      name: d.name || "",
      number: d.number || "",
      createdAt: undefined,
      passwordHash: this.withdrawPasswordHash,
      legacy: true
    });
  }

  return out;
};

/* ==================================================
   AUTO SYNC: isAdmin ↔ role
   Existing functionality preserved.
================================================== */

UserSchema.pre("save", function (next) {
  if (this.isAdmin === true) {
    this.role = "admin";
  }

  next();
});

module.exports = mongoose.model("User", UserSchema);