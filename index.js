const functions = require("firebase-functions");
const admin = require("firebase-admin");
const axios = require("axios");

admin.initializeApp();


const clientId = functions.config().gst.client_id;
const clientSecret = functions.config().gst.client_secret;
const username = functions.config().gst.username;
const password = functions.config().gst.password;
const gstin = functions.config().gst.gstin;


exports.processBooking = functions.firestore
  .document("bookings/{bookingId}")
  .onUpdate(async (change, context) => {
    const before = change.before.data();
    const after = change.after.data();


    if (before.status !== "finished" && after.status === "finished") {
      const { name, totalAmount, isIntraState } = after;

 
      const gstDetails = calculateGST(totalAmount, 18, isIntraState);
      console.log(`[SANDBOX] Booking: ${name}, GST Details:`, gstDetails);

  
      const authData = await authenticateSandbox();
      if (!authData || !authData.AuthToken) {
        console.error("[SANDBOX] Authentication failed");
        return;
      }

 
      const result = await fileGSTInvoiceSandbox(after, gstDetails, authData.AuthToken);
      console.log("[SANDBOX] GST Filing Result:", result);


      await change.after.ref.update({
        gstDetails,
        gstFiled: true,
        gstResult: result,
        authToken: authData.AuthToken
      });
    }
  });


function calculateGST(totalAmount, gstRate = 18, isIntraState = true) {
  const gstAmount = (totalAmount * gstRate) / 100;

  if (isIntraState) {
    return {
      CGST: gstAmount / 2,
      SGST: gstAmount / 2,
      IGST: 0,
      totalGST: gstAmount,
    };
  } else {
    return {
      CGST: 0,
      SGST: 0,
      IGST: gstAmount,
      totalGST: gstAmount,
    };
  }
}


async function authenticateSandbox() {
  try {
    const response = await axios.post(
      "https://apisandbox.whitebooks.in/einvoice/authenticate?email=shuklasamanvay8@gmail.com",
      {
        UserName: username,
        Password: password,
        ClientId: clientId,
        ClientSecret: clientSecret,
        GSTIN: gstin
      }
    );

    if (response.data.status_cd === "Sucess") {
      return response.data.data; // Returns AuthToken, SEK, etc.
    } else {
      console.error("[SANDBOX] Auth Error:", response.data.status_desc);
      return null;
    }
  } catch (error) {
    console.error("[SANDBOX] Auth Exception:", error.message);
    return null;
  }
}


async function fileGSTInvoiceSandbox(booking, gstDetails, authToken) {
  try {
    const payload = {
      gstin: gstin,
      invoice_data: {
        customerName: booking.name,
        totalAmount: booking.totalAmount,
        CGST: gstDetails.CGST,
        SGST: gstDetails.SGST,
        IGST: gstDetails.IGST
      }
    };

    const response = await axios.post(
      "https://apisandbox.whitebooks.in/einvoice/file-invoice",
      payload,
      {
        headers: {
          Authorization: `Bearer ${authToken}`,
          "Content-Type": "application/json"
        }
      }
    );

    return response.data;
  } catch (error) {
    console.error("[SANDBOX] File Invoice Error:", error.message);
    return { success: false, error: error.message };
  }
}
